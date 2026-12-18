// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO_SHOP, renderKiosk, terminalByHand, type RenderedKiosk } from '@makan/station/testing';
import { copy } from '../copy.ts';
import { reviewOrder } from './fixtures.ts';

/** A member pass as the member page's QR carries it (crm MEMBER_PASS_PATTERN). */
const PASS = 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9v4318';

/** One Aclas OS2 frame (seams/scale/device/frames.ts): stable, positive, `grams` as kg with 3 decimals. */
function aclasFrame(grams: number): number[] {
  const weight = `${String(Math.floor(grams / 1000)).padStart(2, '0')}.${String(grams % 1000).padStart(3, '0')}`;
  const ascii = `S ${weight}kg`;
  const body = Array.from({ length: ascii.length }, (_, at) => ascii.charCodeAt(at));
  const bcc = body.reduce((xor, byte) => xor ^ byte, 0);
  return [0x01, 0x02, ...body, bcc, 0x03, 0x04, grams === 0 ? 0x10 : 0x00];
}

/** The Android USB serial module the Aclas OS2 adapter opens, as the kiosk build has it: the test feeds the scale's frames. */
function usbSerialModule() {
  let bytes: ((event: { readonly vendorId: number; readonly productId: number; readonly bytes: readonly number[] }) => void) | undefined;
  return {
    module: {
      open: () => Promise.resolve('open' as const),
      close: () => undefined,
      addListener: (event: string, listener: never) => {
        if (event === 'onBytes') bytes = listener;
        return { remove: () => undefined };
      },
    },
    weigh: (grams: number) => {
      bytes?.({ vendorId: 0x1a86, productId: 0x7523, bytes: aclasFrame(grams) });
    },
  };
}

const global = globalThis as { expo?: unknown };
let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
  delete global.expo;
  vi.useRealTimers();
});

/** Every word on the screen and every test id: neither may say demo or test, in any of the kiosk's languages. */
function expectNoTestMarks(shown: RenderedKiosk, screen: string): void {
  const marks = shown.texts().filter((text) => /\bdemo\b|演示|\btest\b|测试|ujian/i.test(text));
  expect([screen, marks]).toEqual([screen, []]);
  expect([screen, shown.testIDs('demo-')]).toEqual([screen, []]);
}

describe('a test outlet kiosk with the real scale and scanner (aclas-os2, key-wedge), as the demo APK is built', () => {
  it('a member orders and pays end to end, and no screen shows a test mark, the demo panel or its toggle', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const usb = usbSerialModule();
    global.expo = { modules: { MakanUsbSerial: usb.module } };
    const u1 = DEMO_SHOP['u1'];
    if (u1 === undefined) throw new Error('the demo shop has u1');
    const terminal = terminalByHand();
    kiosk = await renderKiosk({ ...u1, adapters: { ...u1.adapters, scale: 'aclas-os2', scanner: 'key-wedge' } }, { devices: terminal.devices });
    const shown = kiosk;
    expect(shown.station.adapters).toEqual({ ok: true });
    expect(shown.station.binding.trading.mode).toBe('test');
    expectNoTestMarks(shown, 'start');

    await shown.press('start');
    await shown.press('dining-dine-in');
    expectNoTestMarks(shown, 'member');
    await shown.typeKeys(`${PASS}\n`);
    await shown.settle();
    expect(shown.has('member-chip')).toBe(true);
    // A test outlet's member sees their vouchers, as on a live outlet.
    expect(shown.has('voucher-prompt')).toBe(true);
    expectNoTestMarks(shown, 'voucher prompt');
    await shown.press('offer-no');

    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    await shown.press(base);
    const [spice] = shown.testIDs('spice-');
    if (spice === undefined) throw new Error('the sample menu has no spice');
    await shown.press(spice);
    usb.weigh(0);
    usb.weigh(486);
    await shown.settle();
    expectNoTestMarks(shown, 'order');
    await reviewOrder(shown);
    expectNoTestMarks(shown, 'bill');

    await shown.press('continue');
    await shown.typeKeys('KM-BZ-DMBZ00000007\n');
    await shown.typeKeys('KM-CL-DMCC00000003\n');
    await shown.settle();
    expectNoTestMarks(shown, 'buzzer and clip');
    await shown.press('pay');
    expectNoTestMarks(shown, 'pay');
    await shown.press('pay-card');
    await shown.settle();
    expect([shown.has('pay-card'), shown.has('new-order'), terminal.waiting()]).toEqual([false, false, 1]);
    expect(shown.texts()).toContain(copy.en.cardWait);
    expectNoTestMarks(shown, 'paying');
    expect(terminal.answer()).toBe(true);
    for (let second = 0; second < 3; second += 1) {
      await act(() => vi.advanceTimersByTimeAsync(1000));
      await shown.settle();
    }
    expect(shown.has('new-order')).toBe(true);
    expectNoTestMarks(shown, 'done');
  });
});
