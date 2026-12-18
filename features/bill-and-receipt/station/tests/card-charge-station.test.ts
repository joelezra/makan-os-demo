// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { sen, stationStream } from '@makan/contracts';
import { DEMO_SHOP, renderKiosk, rowsOf, terminalByHand, type RenderedKiosk } from '@makan/station/testing';
import { menuItems } from '../../../menu-catalogue/domain/index.ts';
import { DraftStarted, draftPayments, paymentFollowUps, tenderAttempts } from '../../domain/index.ts';
import { managerAlerts } from '../../domain/values.ts';
import { answer, cardApproved, walletApproved } from '../../../../seams/card-terminal/port/tests/contract.ts';
import { emulators } from '@makan/emulators';


let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

/**
 * The card charge on a booted kiosk station, which runs it after every
 * append: its own event store, its executor and the card terminal's emulator. A diner's locked bowl starts a tender
 * attempt; the effect takes it to the terminal once and records the answer,
 * and an approval issues the bill. Never a real terminal (emulator only).
 */
async function lockedDraft(devices?: ReturnType<typeof terminalByHand>['devices'], binding?: Parameters<typeof renderKiosk>[0], start: Parameters<typeof renderKiosk>[1] = {}) {
  kiosk = await renderKiosk(binding, devices === undefined ? start : { ...start, devices });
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
  return { station, run, draftId, terminal: station.devices['card terminal'] };
}

/** u1 bound to the X990 adapter instead of the emulator. */
function onX990() {
  const u1 = DEMO_SHOP['u1'];
  if (u1 === undefined) throw new Error('the demo shop has u1');
  return { ...u1, adapters: { ...u1.adapters, 'card terminal': 'ghl-x990' } };
}

/**
 * The station Android build's USB module, played by the test as the outlet's
 * X990: each sale frame is answered a moment later on the line with `reply`
 * (for the amount and cashier field it asked). `written` is every request's
 * text, command first.
 */
function playedX990(reply: (amount: number, cashier: string) => Uint8Array) {
  const listeners: ((event: { vendorId: number; productId: number; bytes: readonly number[] }) => void)[] = [];
  const written: string[] = [];
  let device = { vendorId: 0, productId: 0 };
  const module = {
    open: () => Promise.resolve('open' as const),
    write: (vendorId: number, productId: number, bytes: readonly number[]) => {
      device = { vendorId, productId };
      const request = String.fromCharCode(...bytes.slice(1, 26));
      written.push(request);
      const frame = reply(Number(request.slice(3, 15)), request.slice(21, 25));
      setTimeout(() => {
        for (const listener of listeners) listener({ vendorId, productId, bytes: [...frame] });
      }, 0);
      return Promise.resolve(bytes.length);
    },
    close: () => undefined,
    addListener: (event: string, listener: (typeof listeners)[number]) => {
      if (event === 'onBytes') listeners.push(listener);
      return { remove: () => undefined };
    },
  };
  const global = globalThis as { expo?: unknown };
  global.expo = { modules: { MakanUsbSerial: module } };
  return {
    written,
    /** The terminal sends a frame on its own, as a late answer. */
    send: (frame: Uint8Array) => {
      for (const listener of listeners) listener({ ...device, bytes: [...frame] });
    },
    unplug: () => {
      delete global.expo;
    },
  };
}

/** The attempt once the terminal's answer, which comes back on the line after the write, has been recorded (or `rounds` of 10 ms have passed). */
async function answeredOnTheLine(station: RenderedKiosk['station'], draftId: string, rounds = 50) {
  const attemptNow = async () => [...(await rowsOf(station, tenderAttempts)).values()].find((row) => row.draftId === draftId);
  for (let wait = 0; wait < rounds && (await attemptNow())?.state === 'in flight'; wait += 1) {
    await new Promise((done) => setTimeout(done, 10));
    await station.effectsIdle();
  }
  return attemptNow();
}

describe('bill-and-receipt card charge on the kiosk station', () => {
  it('an approved card makes the bill: one sale for the frozen due reaches the terminal, and the draft is paid', async () => {
    const { station, run, draftId, terminal } = await lockedDraft();
    terminal.arm('approve');
    await run('start tender attempt', { draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
    // The booted station runs the card charge after the append, off the command queue.
    await station.effectsIdle();
    const attempt = [...(await rowsOf(station, tenderAttempts)).values()].find((row) => row.draftId === draftId);
    expect(attempt?.state).toBe('confirmed');
    // 486 g: RM 34.02 on the order, RM 34.00 asked after the one rounding line.
    expect(terminal.observed()).toEqual([expect.objectContaining({ kind: 'charge', amount: 3400, attemptId: attempt?.attemptId })]);
    expect((await rowsOf(station, draftPayments)).get(draftId)?.bill).toMatchObject({ collected: 3400 });
  });

  it('a declined card makes no bill and the draft can be paid again; the terminal saw one sale', async () => {
    const { station, run, draftId, terminal } = await lockedDraft();
    terminal.arm('card-not-presented');
    await run('start tender attempt', { draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
    // The booted station runs the card charge after the append, off the command queue.
    await station.effectsIdle();
    const payments = (await station.executor.rows(draftPayments)).get(draftId);
    expect(payments).toMatchObject({ bill: null, holding: null, attempts: 1 });
    expect(terminal.observed().filter((sent) => sent.kind === 'charge')).toHaveLength(1);
  });

  it('a terminal that answers unresolved stays held: the attempt parks and the next sale waits for the terminal to be free', async () => {
    const { station, run, draftId, terminal } = await lockedDraft();
    // The terminal gave up by itself (its rail timeout) and the one resolve heard nothing: nobody knows whether the card paid.
    terminal.arm('timeout');
    await run('start tender attempt', { draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
    await station.effectsIdle();
    const attempt = [...(await rowsOf(station, tenderAttempts)).values()].find((row) => row.draftId === draftId);
    expect(attempt?.state).toBe('parked');
    // Held like a call with no answer, so the next diner never taps a card while the terminal may still be on this sale.
    const status = station.effects().find((one) => one.effect === 'card charge');
    expect(status?.held).toBe('waiting for the card terminal to be free');
    expect(status?.since).not.toBeNull();
  });
  it('a kiosk bound to the X990 runs one adapter on its USB line: the attempt freezes its declaration, and its one sale frame goes out on that line', async () => {
    // The station Android build's USB module, played by the test: the line opens, and the write fails, so the attempt parks with nothing resent.
    const opened: number[][] = [];
    const written: number[][] = [];
    const module = {
      open: (...args: number[]) => {
        opened.push(args.filter((arg) => typeof arg === 'number'));
        return Promise.resolve('open' as const);
      },
      write: (_vendorId: number, _productId: number, bytes: readonly number[]) => {
        written.push([...bytes]);
        return Promise.resolve(-1);
      },
      close: () => undefined,
      addListener: () => ({ remove: () => undefined }),
    };
    const global = globalThis as { expo?: unknown };
    global.expo = { modules: { MakanUsbSerial: module } };
    try {
      const u1 = DEMO_SHOP['u1'];
      if (u1 === undefined) throw new Error('the demo shop has u1');
      const { station, run, draftId } = await lockedDraft(undefined, { ...u1, adapters: { ...u1.adapters, 'card terminal': 'ghl-x990' } });
      expect(station.adapters).toEqual({ ok: true });
      await run('start tender attempt', { draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
      await station.effectsIdle();
      const attempted = (await station.store.read(stationStream(station.binding.stationId, station.binding.series), 0, 10_000)).filter((event) => event.kind === 'payment attempted');
      expect(attempted.map((event) => event.payload)).toEqual([expect.objectContaining({ railTimeoutMs: 90_000, adapter: { brand: 'ghl-ecr-1.0.17', mode: 'live' } })]);
      // One adapter instance: the X990's line opened once, and its one sale frame (35 bytes, command 020 for RM 34.00) went out on it.
      expect(opened.filter((args) => args[0] === 0x33d9)).toHaveLength(1);
      expect(written).toHaveLength(1);
      expect(String.fromCharCode(...(written[0] ?? []).slice(1, 16))).toBe('020000000003400');
      const attempt = [...(await rowsOf(station, tenderAttempts)).values()].find((row) => row.draftId === draftId);
      expect(attempt?.state).toBe('parked');
    } finally {
      delete global.expo;
    }
  });

  it('an approval whose answer the kiosk refuses to record never settles silently: the refusal is recorded, the attempt still owes a bill or a void, and the manager is alerted', async () => {
    // A terminal that approves another amount than the frame asked: its answer is refused ('answer for another attempt'), yet money may have moved.
    const { devices, terminal } = terminalByHand();
    const misread: typeof terminal = {
      ...terminal,
      charge: async (request) => {
        const answer = await terminal.charge(request);
        return answer.outcome === 'approved' ? { ...answer, approval: { ...answer.approval, requested: sen(answer.approval.requested + 100) } } : answer;
      },
    };
    const { station, run, draftId } = await lockedDraft({ ...devices, 'card terminal': misread });
    terminal.arm('approve');
    await run('start tender attempt', { draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
    await station.effectsIdle();
    const stored = await station.store.read(stationStream(station.binding.stationId, station.binding.series), 0, 10_000);
    const attempted = stored.find((event) => event.kind === 'payment attempted');
    const attempt = [...(await rowsOf(station, tenderAttempts)).values()].find((row) => row.draftId === draftId);
    const refused = { effect: 'card charge', settling: { eventId: attempted?.eventId, kind: 'payment attempted' }, command: 'record rail answer', refusal: 'answer for another attempt' };
    expect(stored.filter((event) => event.kind === 'rail answer refused').map((event) => event.payload)).toEqual([{ attemptId: attempt?.attemptId, draftId, refused }]);
    // No bill and no void, and nothing settled it away: the attempt still holds the draft and is on the kiosk's follow-up list.
    expect(attempt).toMatchObject({ state: 'in flight', void: 'none', answerRefused: { refused } });
    expect((await rowsOf(station, draftPayments)).get(draftId)).toMatchObject({ bill: null, holding: { attemptId: attempt?.attemptId, state: 'in flight' } });
    expect((await rowsOf(station, paymentFollowUps)).get(station.binding.stationId)?.unrecorded).toEqual([{ attemptId: attempt?.attemptId, refused }]);
    expect(managerAlerts(await rowsOf(station, tenderAttempts), { ago: () => 0 })).toEqual([{ attemptId: attempt?.attemptId, what: 'answer not recorded', outletId: attempt?.outletId, stationId: attempt?.stationId, buzzer: 7, amount: 3400, startedAt: attempt?.startedAt, terminalInvoice: null, tries: null }]);
    // The terminal saw one sale, and the card charge goes on to the next one.
    expect(terminal.observed().filter((sent) => sent.kind === 'charge')).toHaveLength(1);
    expect(station.effects().find((one) => one.effect === 'card charge')?.held).toBeNull();
  });

  it('an approval whose record the full disk rejects is never charged twice: the next tap recovers it in doubt with the terminal held, and it ends in a bill', async () => {
    const { devices, terminal } = terminalByHand();
    const disk = devices['station event store'];
    // The terminal approves, and the disk is full just as the kiosk writes 'payment confirmed'. Every sale the kiosk asks for is counted: the emulator refuses a repeat by itself, a GHL terminal would take it.
    let asked = 0;
    const fullAfterCharge: typeof terminal = {
      ...terminal,
      charge: async (request) => {
        asked += 1;
        const answer = await terminal.charge(request);
        disk.arm('disk-full');
        return answer;
      },
    };
    const { station, run, draftId } = await lockedDraft({ ...devices, 'card terminal': fullAfterCharge });
    terminal.arm('approve');
    await run('start tender attempt', { draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
    await station.effectsIdle();
    expect(asked).toBe(1);
    // Space is back and the next diner taps: the started charge is recovered, never sent again.
    disk.arm('healthy');
    await run('start draft', {});
    await station.effectsIdle();
    expect(asked).toBe(1);
    const attempt = [...(await rowsOf(station, tenderAttempts)).values()].find((row) => row.draftId === draftId);
    // The in-doubt path: recorded lost (parked, the terminal held), then asked again with a read that sends no sale, which hears the approval and makes the bill.
    const kinds = (await station.store.read(stationStream(station.binding.stationId, station.binding.series), 0, 10_000)).map((event) => event.kind);
    expect(kinds.slice(kinds.indexOf('payment attempted'), kinds.indexOf('bill issued') + 1)).toEqual(['payment attempted', 'draft started', 'tender attempt parked', 'payment confirmed', 'bill issued']);
    expect(attempt?.state).toBe('confirmed');
    expect((await rowsOf(station, draftPayments)).get(draftId)?.bill).toMatchObject({ collected: 3400 });
  });

  it('a terminal answer that carries the full card number, its expiry and the cardholder name leaves none of them in any event or row (T17)', async () => {
    // A terminal (or a codec bug) that hands over more than the port declares: the approval below adds what must never be kept.
    // The kiosk's emulators; the terminal itself answers at once.
    const { devices, terminal } = terminalByHand();
    const leaky: typeof terminal = {
      ...terminal,
      charge: async (request) => {
        const answer = await terminal.charge(request);
        return answer.outcome === 'approved' ? { ...answer, approval: { ...answer.approval, pan: '4111111111114242', expiry: '1229', cardholderName: 'TAN AH KOW' } as typeof answer.approval } : answer;
      },
    };
    const { station, run, draftId } = await lockedDraft({ ...devices, 'card terminal': leaky });
    terminal.arm('approve');
    await run('start tender attempt', { draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
    await station.effectsIdle();
    const stored = JSON.stringify(await station.store.read(stationStream(station.binding.stationId, station.binding.series), 0, 10_000));
    const rows = JSON.stringify([...(await station.executor.rows(tenderAttempts)).values(), ...(await station.executor.rows(draftPayments)).values()]);
    // The payment went through and kept the card as its type and last 4 only.
    expect(stored).toContain('"last4":"4242"');
    for (const kept of [stored, rows]) {
      expect(kept).not.toContain('4111111111114242');
      expect(kept).not.toContain('TAN AH KOW');
      expect(kept).not.toMatch(/"(pan|expiry|cardholderName)"/);
      // No run of 13 to 19 digits outside a hex hash: no card number in any field.
      expect(kept.match(/(?<![0-9a-f])\d{13,19}(?![0-9a-f])/g) ?? []).toEqual([]);
    }
  });

  // G48: the terminal names payers and approval codes in ways the outlet's X990 has not shown yet (mixed case, a dash, an inner space). Money moved, so the approval is recorded and the bill issued.
  it.each([
    ['a wallet named in mixed case', { payer: { kind: 'wallet', walletName: 'GrabPay', walletReference: 'EPA000980020' }, approvalCode: undefined }],
    ['a card name with a dash', { payer: { kind: 'card', scheme: 'mastercard', schemeName: 'MASTER-DEBIT', last4: '4242' } }],
    ['an approval code with an inner space', { approvalCode: 'AB 123' }],
  ] as const)('an approval from %s is charged once and makes the bill, and the kiosk is free for the next diner', async (_name, odd) => {
    const { devices, terminal } = terminalByHand();
    const unusual: typeof terminal = {
      ...terminal,
      charge: async (request) => {
        const answer = await terminal.charge(request);
        return answer.outcome === 'approved' ? { ...answer, approval: { ...answer.approval, ...odd } } : answer;
      },
    };
    const { station, run, draftId } = await lockedDraft({ ...devices, 'card terminal': unusual });
    terminal.arm('approve');
    await run('start tender attempt', { draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
    await station.effectsIdle();
    const attempt = [...(await rowsOf(station, tenderAttempts)).values()].find((row) => row.draftId === draftId);
    expect(terminal.observed().filter((sent) => sent.kind === 'charge')).toHaveLength(1);
    expect(attempt?.state).toBe('confirmed');
    expect((await rowsOf(station, draftPayments)).get(draftId)).toMatchObject({ holding: null, bill: { collected: 3400 } });
  });

  it('a kiosk bound to the X990 records a QR approval whose wallet the terminal names in mixed case, and issues the bill (G48)', async () => {
    // The X990 answers the sale with its approval, a wallet named "GrabPay".
    const x990 = playedX990((amount, cashier) => answer({ ...walletApproved, cardName: 'GrabPay', gross: amount, net: 0, cashier }));
    try {
      const { station, run, draftId } = await lockedDraft(undefined, onX990());
      await run('start tender attempt', { draftId, rail: 'qr', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
      const attempt = await answeredOnTheLine(station, draftId);
      expect(attempt).toMatchObject({ state: 'confirmed', payer: { kind: 'wallet', walletName: 'GrabPay' } });
      expect((await rowsOf(station, draftPayments)).get(draftId)).toMatchObject({ holding: null, bill: { collected: 3400 } });
    } finally {
      x990.unplug();
    }
  });

  it('a kiosk bound to the X990 keeps an approval its store failed to record: the same answer is recorded again, the sale never sent twice (G53)', async () => {
    const x990 = playedX990((amount, cashier) => answer({ ...cardApproved, gross: amount, net: 0, cashier }));
    // The disk refuses the write of the approval once, as a full disk or a busy SQLite does.
    const devices = emulators();
    const disk = devices['station event store'];
    let failures = 1;
    const store: typeof disk = {
      ...disk,
      append: (events, write) => {
        if (failures > 0 && events.some((event) => event.kind === 'payment confirmed')) {
          failures -= 1;
          return Promise.reject(new Error('disk I/O error'));
        }
        return disk.append(events, write);
      },
    };
    try {
      const { station, run, draftId } = await lockedDraft(undefined, onX990(), { devices, store });
      await run('start tender attempt', { draftId, rail: 'card', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
      const attempt = await answeredOnTheLine(station, draftId, 300);
      expect(x990.written.filter((frame) => frame.startsWith('020'))).toHaveLength(1);
      expect(failures).toBe(0);
      expect(attempt).toMatchObject({ state: 'confirmed', payer: { kind: 'card', last4: '0000' } });
      expect((await rowsOf(station, draftPayments)).get(draftId)).toMatchObject({ holding: null, bill: { collected: 3400 } });
    } finally {
      x990.unplug();
    }
  });

  it('a kiosk bound to the X990 parks a sale the terminal ended after the diner showed a wallet, and never lets the draft be paid again meanwhile (G55)', async () => {
    // The terminal's card wait ran out (CT) with its QR shown: the wallet app may still finish the payment.
    const x990 = playedX990((amount, cashier) => answer({ code: 'CT', cardType: '11', cardName: 'DUITNOW QR', gross: amount, cashier }));
    try {
      const { station, run, draftId } = await lockedDraft(undefined, onX990());
      await run('start tender attempt', { draftId, rail: 'qr', service: { buzzer: 7, clips: [12], dining: 'dine in' } });
      const attempt = await answeredOnTheLine(station, draftId);
      expect(attempt).toMatchObject({ state: 'parked', declined: null });
      expect((await station.store.read(stationStream(station.binding.stationId, station.binding.series), 0, 10_000)).some((event) => event.kind === 'tender attempt parked' && (event.payload as { why?: string }).why === 'wallet presented')).toBe(true);
      expect((await rowsOf(station, draftPayments)).get(draftId)).toMatchObject({ holding: { state: 'parked' }, bill: null });
      const again = await station.executor.execute('start tender attempt', { draftId, rail: 'qr', service: { buzzer: 7, clips: [12], dining: 'dine in' } }, { kind: 'device', stationId: station.binding.stationId });
      expect(again).toMatchObject({ outcome: 'refused', refusal: 'attempt open' });
      expect(x990.written.filter((frame) => frame.startsWith('020'))).toHaveLength(1);
      // The wallet app finishes: its approval comes after the CT, and the parked attempt confirms with the bill.
      const cashier = x990.written[0]?.slice(21, 25) ?? '';
      x990.send(answer({ ...walletApproved, gross: 3400, net: 0, cashier }));
      const settled = async () => [...(await rowsOf(station, tenderAttempts)).values()].find((row) => row.draftId === draftId);
      for (let wait = 0; wait < 300 && (await settled())?.state === 'parked'; wait += 1) {
        await new Promise((done) => setTimeout(done, 10));
        await station.effectsIdle();
      }
      expect(await settled()).toMatchObject({ state: 'confirmed' });
      expect((await rowsOf(station, draftPayments)).get(draftId)).toMatchObject({ holding: null, bill: { collected: 3400 } });
      expect(x990.written.filter((frame) => frame.startsWith('020'))).toHaveLength(1);
    } finally {
      x990.unplug();
    }
  });
});
