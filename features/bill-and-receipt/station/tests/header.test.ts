// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderKiosk, type RenderedKiosk } from '@makan/station/testing';
import { reviewOrder } from './fixtures.ts';
import { copy } from '../copy.ts';

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
  vi.useRealTimers();
});

const chip = () => document.querySelector('[data-testid="dining-chip"]')?.textContent ?? null;

describe('bill-and-receipt kiosk header', () => {
  it('says takeaway on every screen with a header after the answer: order, pay and paid', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    kiosk = await renderKiosk();
    const shown = kiosk;
    await shown.press('start');
    await shown.press('dining-takeaway');
    expect(['order', chip()]).toEqual(['order', copy.en.takeaway]);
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
    await shown.press('continue');
    expect(['tags', chip()]).toEqual(['tags', null]);
    shown.station.devices.scanner.scan('KM-BZ-DMBZ00000007');
    shown.station.devices.scanner.scan('KM-CL-DMCC00000003');
    await shown.settle();
    await shown.press('pay');
    expect(['pay', chip()]).toEqual(['pay', copy.en.takeaway]);
    await shown.press('pay-card');
    for (let second = 0; second < 3; second += 1) {
      await act(() => vi.advanceTimersByTimeAsync(1000));
      await shown.settle();
    }
    expect(shown.has('new-order')).toBe(true);
    expect(['done', chip()]).toEqual(['done', copy.en.takeaway]);
  });
});
