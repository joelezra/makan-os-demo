// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stationStream, type StaffId } from '@makan/contracts';
import { emulators } from '@makan/emulators';
import { renderKiosk, rowsOf, stationTime, type RenderedKiosk } from '@makan/station/testing';
import { menuItems } from '../../../menu-catalogue/domain/index.ts';
import { DEFAULT_RECEIPT_PRINTING, DraftStarted, RECEIPT_GIVE_UP_MS, ReceiptPrintingSet, issuedReceipts, type ReceiptPrinting } from '../../domain/index.ts';

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

const staff = { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e3' as StaffId, role: 'owner' } as const;

/**
 * The receipt effect on a booted kiosk: a diner's 486 g bowl paid by card on
 * the card terminal's emulator, then a staff reprint printed on the printer's
 * emulator. The station's clock and timers move by hand.
 */
async function paidBill(trading: 'test' | 'live' = 'test', printing: ReceiptPrinting = 'when staff ask') {
  const time = stationTime('2026-11-19T12:05:00.000+08:00');
  const devices = emulators();
  const set = printing === DEFAULT_RECEIPT_PRINTING ? [] : [{ event: ReceiptPrintingSet, payload: { printing, was: DEFAULT_RECEIPT_PRINTING }, atStationOutlet: true }];
  kiosk = await renderKiosk(undefined, { devices, clock: time.clock, after: time.after, ...(trading === 'live' && { screensTrading: { mode: 'live' } }) }, set);
  const shown = kiosk;
  const { station } = shown;
  const device = { kind: 'device', stationId: station.binding.stationId } as const;
  const run = async (kind: string, body: object, actor: typeof device | typeof staff = device) => {
    const answer = await station.executor.execute(kind, body, actor);
    if (answer.outcome !== 'accepted') throw new Error(`${kind} refused: ${answer.refusal}`);
    return answer;
  };
  const menu = await rowsOf(station, menuItems);
  const pick = (section: string) => [...menu.entries()].find(([, item]) => item.active && item.price?.section === section)?.[0];
  const pay = async (buzzer: number) => {
    const { draftId } = DraftStarted.payload.parse((await run('start draft', {})).events[0]?.payload);
    await run('pick base', { draftId, itemId: pick('base') });
    const spice = pick('spice');
    if (spice !== undefined) await run('pick spice', { draftId, itemId: spice });
    station.devices.scale.place(486);
    await shown.settle();
    await run('weigh bowl', { draftId });
    await run('review order', { draftId });
    devices['card terminal'].arm('approve');
    await run('start tender attempt', { draftId, rail: 'card', service: { buzzer, clips: [12], dining: 'dine in' } });
    await station.effectsIdle();
    const paid = [...(await rowsOf(station, issuedReceipts)).values()].find((row) => row.bill.service.buzzer === buzzer);
    if (paid === undefined) throw new Error('the paid bill issued no receipt row');
    return paid;
  };
  const issued = await pay(7);
  const reprint = () => run('reprint receipt', { billId: issued.billId }, staff);
  const stored = async (kind: string) => (await station.store.read(stationStream(station.binding.stationId, station.binding.series), 0, 10_000)).filter((event) => event.kind === kind);
  const row = async () => (await rowsOf(station, issuedReceipts)).get(issued.billId);
  return { station, time, devices, issued, pay, reprint, stored, row, printer: devices.printer };
}

const panelText = () => document.querySelector('[data-testid="demo-panel"]')?.textContent ?? '';

async function openPanel(shown: RenderedKiosk) {
  await shown.settle();
  if (!shown.has('demo-panel')) await shown.press('demo-toggle');
}

const texts = (lines: readonly { readonly kind: string; readonly text?: string; readonly left?: string; readonly right?: string }[]) => lines.map((line) => line.text ?? `${line.left ?? ''}|${line.right ?? ''}`);

describe('bill-and-receipt receipt reprint on the kiosk station', () => {
  it('prints the first receipt of every bill by default, no COPY on it and no QR on a kiosk with no public site; a reprint then prints a COPY, with no QR either', async () => {
    const { station, issued, reprint, stored, row, printer } = await paidBill('test', 'every bill');
    const [first, ...more] = printer.observed();
    expect(more).toEqual([]);
    expect(first?.key).toBe(issued.billIssuedEventId);
    expect(texts(first?.document.lines ?? [])).toEqual(expect.arrayContaining(['Buzzer 7', `Receipt no.|${issued.receiptNumber}`]));
    expect(texts(first?.document.lines ?? [])).not.toContain('COPY');
    expect(first?.document.lines.some((line) => line.kind === 'qr')).toBe(false);
    expect(await row()).toMatchObject({ printed: true, copies: 0 });
    await reprint();
    await station.effectsIdle();
    const [, copy] = printer.observed();
    expect(texts(copy?.document.lines ?? [])).toContain('COPY');
    expect(copy?.document.lines.some((line) => line.kind === 'qr')).toBe(false);
    expect((await stored('receipt printed')).map((event) => (event.payload as { readonly copy: boolean }).copy)).toEqual([false, true]);
  });

  it('a staff reprint prints a COPY with the same receipt number, records it printed as a copy, and names who asked', async () => {
    const { station, issued, reprint, stored, row, printer } = await paidBill();
    expect(issued).toMatchObject({ printed: false, copies: 0 });
    expect(printer.observed()).toEqual([]);
    const asked = await reprint();
    await station.effectsIdle();
    const [copy] = printer.observed();
    expect(copy?.key).toBe(asked.events[0]?.eventId);
    expect(copy?.document).toMatchObject({ kind: 'receipt', trading: 'test' });
    expect(texts(copy?.document.lines ?? [])).toEqual(expect.arrayContaining(['Buzzer 7', 'COPY', `Receipt no.|${issued.receiptNumber}`]));
    expect(await stored('receipt printed')).toEqual([expect.objectContaining({ payload: { billId: issued.billId, receiptNumber: issued.receiptNumber, copy: true, paperLow: false } })]);
    expect(await stored('receipt reprint asked')).toEqual([expect.objectContaining({ actor: staff, payload: { billId: issued.billId, receiptNumber: issued.receiptNumber } })]);
    expect(await row()).toMatchObject({ printed: false, copies: 1 });
  });

  it('reprints while the card terminal is offline: the reprint never reaches the terminal', async () => {
    const { station, devices, reprint, row, printer } = await paidBill();
    devices['card terminal'].arm('terminal-offline');
    const charges = devices['card terminal'].observed().length;
    await reprint();
    await station.effectsIdle();
    expect(printer.observed()).toHaveLength(1);
    expect(devices['card terminal'].observed()).toHaveLength(charges);
    expect(await row()).toMatchObject({ copies: 1 });
  });

  it('with no paper the copy waits and retries; paper loaded, it prints once', async () => {
    const { station, time, reprint, stored, row, printer } = await paidBill();
    printer.arm('paper-out');
    await reprint();
    await station.effectsIdle();
    expect(printer.observed()).toEqual([]);
    expect(station.effects().find((effect) => effect.effect === 'print a receipt')).toMatchObject({ waiting: 1, held: 'paper out' });
    printer.loadPaper();
    await time.advance(30_000, station);
    expect(printer.observed()).toHaveLength(1);
    expect(await stored('receipt printed')).toHaveLength(1);
    expect(await row()).toMatchObject({ copies: 1 });
  });

  it('with no paper for 2 minutes it gives up and records the copy not printed, paper out, so staff can reprint it', async () => {
    const { station, time, issued, reprint, stored, row, printer } = await paidBill();
    printer.arm('paper-out');
    await reprint();
    await time.advance(RECEIPT_GIVE_UP_MS + 30_000, station);
    expect(printer.observed()).toEqual([]);
    expect(await stored('receipt not printed')).toEqual([expect.objectContaining({ payload: { billId: issued.billId, receiptNumber: issued.receiptNumber, copy: true, why: 'paper out' } })]);
    expect(await stored('receipt printed')).toEqual([]);
    expect(await row()).toMatchObject({ copies: 0 });
  });

  it('a bill this kiosk never issued is refused, and nothing prints', async () => {
    const { station, printer } = await paidBill();
    const answer = await station.executor.execute('reprint receipt', { billId: '0192a1b2-0000-7000-8000-00000000b0ff' }, staff);
    expect(answer).toMatchObject({ outcome: 'refused', refusal: 'unknown bill' });
    await station.effectsIdle();
    expect(printer.observed()).toEqual([]);
  });

  it('the demo panel reprints the last receipt, as a staff member at the kiosk would, so a test kiosk proves its printer', async () => {
    const { station, issued, printer } = await paidBill();
    const shown = kiosk;
    if (shown === undefined) throw new Error('the kiosk is rendered');
    await shown.settle();
    if (!shown.has('demo-reprint-last')) await shown.press('demo-toggle');
    expect(shown.has('demo-reprint-last')).toBe(true);
    await shown.press('demo-reprint-last');
    await station.effectsIdle();
    const [copy] = printer.observed();
    expect(texts(copy?.document.lines ?? [])).toEqual(expect.arrayContaining(['COPY', `Receipt no.|${issued.receiptNumber}`]));
  });

  it('the demo panel says which printer adapter the kiosk is bound to, so an emulated printer never passes for paper', async () => {
    await paidBill();
    const shown = kiosk;
    if (shown === undefined) throw new Error('the kiosk is rendered');
    await openPanel(shown);
    expect(panelText()).toContain('Printer: emulator');
  });

  it('the demo reprint shows what the printer answered, never Printed in advance: offline while it is off, printed once it is back', async () => {
    const { station, time, printer, stored } = await paidBill();
    const shown = kiosk;
    if (shown === undefined) throw new Error('the kiosk is rendered');
    await openPanel(shown);
    printer.arm('offline');
    await shown.press('demo-reprint-last');
    await station.effectsIdle();
    await shown.settle();
    expect(panelText()).toContain(': offline.');
    expect(panelText()).not.toMatch(/printed/i);
    printer.arm('printed');
    await time.advance(30_000, station);
    await shown.settle();
    expect(panelText()).toContain(': printed.');
    const [asked] = await stored('receipt reprint asked');
    expect(asked?.actor).toEqual({ kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e2', role: 'owner' });
  });

  it('a demo reprint the printer never took says not printed, reprint again, once the kiosk gives up on it: never offline forever', async () => {
    const { station, time, issued, printer, stored } = await paidBill();
    const shown = kiosk;
    if (shown === undefined) throw new Error('the kiosk is rendered');
    await openPanel(shown);
    printer.arm('offline');
    await shown.press('demo-reprint-last');
    await station.effectsIdle();
    await shown.settle();
    expect(panelText()).toContain(`Reprint of ${issued.receiptNumber}: offline.`);
    await time.advance(RECEIPT_GIVE_UP_MS + 30_000, station);
    await shown.settle();
    expect(await stored('receipt not printed')).toHaveLength(1);
    expect(panelText()).toContain(`Reprint of ${issued.receiptNumber}: not printed, reprint again.`);
    expect(panelText()).not.toContain(': offline.');
  });

  it('a demo reprint the station refuses says so, with the refusal', async () => {
    const { station, issued } = await paidBill();
    const shown = kiosk;
    if (shown === undefined) throw new Error('the kiosk is rendered');
    await openPanel(shown);
    const execute = station.executor.execute.bind(station.executor);
    vi.spyOn(station.executor, 'execute').mockImplementation((kind, body, actor, commandId) => (kind === 'reprint receipt' ? Promise.resolve({ outcome: 'refused', refusal: 'unknown bill' }) : execute(kind, body, actor, commandId)));
    await shown.press('demo-reprint-last');
    await shown.settle();
    expect(panelText()).toContain(`Reprint of ${issued.receiptNumber}: refused (unknown bill).`);
  });

  it('a demo reprint whose command throws shows the error, never waits forever', async () => {
    const { station, issued } = await paidBill();
    const shown = kiosk;
    if (shown === undefined) throw new Error('the kiosk is rendered');
    await openPanel(shown);
    const execute = station.executor.execute.bind(station.executor);
    vi.spyOn(station.executor, 'execute').mockImplementation((kind, body, actor, commandId) => (kind === 'reprint receipt' ? Promise.reject(new Error('the event store is full')) : execute(kind, body, actor, commandId)));
    await shown.press('demo-reprint-last');
    await shown.settle();
    expect(panelText()).toContain(`Reprint of ${issued.receiptNumber}: failed (the event store is full).`);
  });

  it("a press shows only its own reprint's answer: a refused first press, then a press that prints, still shown by its receipt once a new bill is paid", async () => {
    const { station, issued, pay } = await paidBill();
    const shown = kiosk;
    if (shown === undefined) throw new Error('the kiosk is rendered');
    await openPanel(shown);
    const execute = station.executor.execute.bind(station.executor);
    vi.spyOn(station.executor, 'execute').mockImplementationOnce(() => Promise.resolve({ outcome: 'refused', refusal: 'unknown bill' })).mockImplementation(execute);
    await shown.press('demo-reprint-last');
    await shown.settle();
    expect(panelText()).toContain('refused (unknown bill)');
    await shown.press('demo-reprint-last');
    await station.effectsIdle();
    await shown.settle();
    expect(panelText()).toContain(`Reprint of ${issued.receiptNumber}: printed.`);
    expect(panelText()).not.toContain('refused');
    const next = await pay(8);
    await shown.settle();
    expect(panelText()).toContain('buzzer 8');
    expect(panelText()).toContain(`Reprint of ${issued.receiptNumber}: printed.`);
    expect(panelText()).not.toContain(`Reprint of ${next.receiptNumber}`);
  });

  it('the panel takes one reprint at a time: no second press while the copy waits on the printer, the button back once it prints', async () => {
    const { station, time, issued, printer } = await paidBill();
    const shown = kiosk;
    if (shown === undefined) throw new Error('the kiosk is rendered');
    await openPanel(shown);
    printer.arm('offline');
    await shown.press('demo-reprint-last');
    await station.effectsIdle();
    await shown.settle();
    expect(panelText()).toContain(`Reprint of ${issued.receiptNumber}: offline.`);
    expect(shown.has('demo-reprint-last')).toBe(false);
    printer.arm('printed');
    await shown.settle();
    expect(shown.has('demo-reprint-last')).toBe(false);
    await time.advance(30_000, station);
    await shown.settle();
    expect(panelText()).toContain(`Reprint of ${issued.receiptNumber}: printed.`);
    expect(shown.has('demo-reprint-last')).toBe(true);
  });

  it('a new bill paid while a reprint waits on the printer keeps that reprint and its wait shown', async () => {
    const { station, issued, pay, printer } = await paidBill();
    const shown = kiosk;
    if (shown === undefined) throw new Error('the kiosk is rendered');
    await openPanel(shown);
    printer.arm('offline');
    await shown.press('demo-reprint-last');
    await station.effectsIdle();
    const next = await pay(8);
    await shown.settle();
    expect(panelText()).toContain(`Last: ${next.receiptNumber}`);
    expect(panelText()).toContain(`Reprint of ${issued.receiptNumber}: offline.`);
    expect(shown.has('demo-reprint-last')).toBe(false);
  });

  it('a reprint the kiosk gives up on after a new bill is paid still says not printed, reprint again, and the button is back', async () => {
    const { station, time, issued, pay, printer } = await paidBill();
    const shown = kiosk;
    if (shown === undefined) throw new Error('the kiosk is rendered');
    await openPanel(shown);
    printer.arm('offline');
    await shown.press('demo-reprint-last');
    await station.effectsIdle();
    await pay(8);
    await time.advance(RECEIPT_GIVE_UP_MS + 30_000, station);
    await shown.settle();
    expect(panelText()).toContain(`Reprint of ${issued.receiptNumber}: not printed, reprint again.`);
    expect(shown.has('demo-reprint-last')).toBe(true);
  });

  it('a live outlet whose scale and scanner are still emulated offers no staff reprint: the demo panel acts as staff on a test outlet only', async () => {
    await paidBill('live');
    const shown = kiosk;
    if (shown === undefined) throw new Error('the kiosk is rendered');
    await shown.settle();
    if (!shown.has('demo-panel')) await shown.press('demo-toggle');
    expect(shown.has('demo-panel')).toBe(true);
    expect(shown.has('demo-reprint-last')).toBe(false);
  });
});
