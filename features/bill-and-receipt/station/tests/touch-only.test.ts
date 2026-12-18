// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderKiosk, terminalByHand, type RenderedKiosk } from '@makan/station/testing';
import { reviewOrder } from './fixtures.ts';

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
  vi.useRealTimers();
});

/** What the diner's screen holds, the demo panel beside it aside. */
const onScreen = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector)).filter((element) => element.closest('[data-testid="demo-panel"]') === null);

/** Every box a key could type into, by testID: the scanner's key catcher only. */
const typingBoxes = () => onScreen('input, textarea').map((element) => element.getAttribute('data-testid') ?? '(no testID)');

/** Every button a key could land on (the scanner's Enter, say). */
const keyFocusable = () => onScreen('[role="button"], button').filter((element) => element.tabIndex >= 0).map((element) => element.getAttribute('data-testid') ?? element.textContent.trim());

function expectTouchOnly(screen: string) {
  expect(typingBoxes().filter((testID) => testID !== 'scan-keys'), `${screen}: a box to type into`).toEqual([]);
  expect(keyFocusable(), `${screen}: a button a key can press`).toEqual([]);
}

describe('bill-and-receipt kiosk, typed by touch only', () => {
  it('the order page, the buzzer and clip step with its typing sheet, and the pay screen show no box to type into and no button a key can press', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const hand = terminalByHand();
    kiosk = await renderKiosk(undefined, { devices: hand.devices });
    const shown = kiosk;
    expectTouchOnly('Start');
    await shown.press('start');
    expectTouchOnly('Dining');
    await shown.press('dining-dine-in');
    expectTouchOnly('Order');
    await shown.press('rail-snacks');
    expectTouchOnly('Order, snacks');
    await shown.press('rail-soup');
    // A tap on a soup opens the bowl's sheet, which holds the spice levels.
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    await shown.press(base);
    const [spice] = shown.testIDs('spice-');
    if (spice === undefined) throw new Error('the sample menu has no spice');
    await shown.press(spice);
    shown.station.devices.scale.place(486);
    await shown.settle();
    await reviewOrder(shown);
    expectTouchOnly('Bill');
    await shown.press('continue');
    expectTouchOnly('Buzzer and clip');
    // Typing opens after 10 seconds with nothing scanned.
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    await shown.settle();
    await shown.press('tag-type');
    await shown.press('pad-7');
    expectTouchOnly('Buzzer typing sheet');
    await shown.press('tag-use');
    shown.station.devices.scanner.scan('KM-CL-DMCC00000003');
    await shown.settle();
    expectTouchOnly('Buzzer and clip, both set');
    await shown.press('pay');
    expectTouchOnly('Pay');
    // The terminal's next answer: no QR scanned in time; then it approves the card.
    hand.terminal.arm('card-not-presented');
    await shown.press('pay-qr');
    expectTouchOnly('Pay by QR');
    hand.answer();
    await shown.station.effectsIdle();
    await shown.settle();
    expectTouchOnly('QR not scanned');
    await shown.press('pay-other');
    expectTouchOnly('Pay, another way');
    hand.terminal.arm('approve');
    await shown.press('pay-card');
    expectTouchOnly('Pay by card');
    hand.answer();
    await shown.station.effectsIdle();
    await shown.settle();
    expectTouchOnly('Paid');
  });
});
