// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { renderKiosk, type RenderedKiosk } from '@makan/station/testing';
import { reviewOrder } from './fixtures.ts';
import { copy } from '../copy.ts';

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

const text = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.textContent ?? '';

async function scan(shown: RenderedKiosk, code: string): Promise<void> {
  shown.station.devices.scanner.scan(code);
  await shown.settle();
}

/** A guest's order on the order page, a soup and a spice picked, the bowl on the scale. */
async function onOrderPage(): Promise<RenderedKiosk> {
  kiosk = await renderKiosk();
  const shown = kiosk;
  await shown.press('start');
  await shown.press('dining-dine-in');
  // A tap on a soup opens the bowl's sheet, which holds the spice levels.
  const [base] = shown.testIDs('base-');
  if (base === undefined) throw new Error('the sample menu has no base');
  await shown.press(base);
  const [spice] = shown.testIDs('spice-');
  if (spice === undefined) throw new Error('the sample menu has no spice');
  await shown.press(spice);
  shown.station.devices.scale.place(486);
  await shown.settle();
  return shown;
}

describe('bill-and-receipt kiosk, a scan on the order page', () => {
  it.each([
    ['a buzzer', 'KM-BZ-DMBZ00000007', copy.en.tagsAfterReview],
    ['a clip', 'KM-CL-DMCC00000012', copy.en.tagsAfterReview],
    ['a voucher card', 'KMV-7Q4M2K9XHR', copy.en.voucherHere],
  ])('%s gets one plain line naming its step, and the order carries on', async (_, code, said) => {
    const shown = await onOrderPage();
    await scan(shown, code);
    expect(shown.texts()).toContain(said);
    expect(shown.has('member-chip')).toBe(false);
    await reviewOrder(shown);
    expect(shown.has('bill-sheet')).toBe(true);
    await shown.press('continue');
    expect(shown.texts()).toContain(copy.en.buzzerHead);
  });
});

describe('bill-and-receipt kiosk, a scan on the pay screen', () => {
  async function onPayScreen(): Promise<RenderedKiosk> {
    const shown = await onOrderPage();
    await reviewOrder(shown);
    await shown.press('continue');
    await scan(shown, 'KM-BZ-DMBZ00000007');
    await scan(shown, 'KM-CL-DMCC00000012');
    await shown.press('pay');
    return shown;
  }

  it.each([
    ['a buzzer', 'KM-BZ-DMBZ00000009', copy.en.tagsBeforePay],
    ['a clip', 'KM-CL-DMCC00000003', copy.en.tagsBeforePay],
    ['a voucher card', 'KMV-7Q4M2K9XHR', copy.en.voucherHere],
  ])('%s gets one plain line naming its step, and changes nothing', async (_, code, said) => {
    const shown = await onPayScreen();
    await scan(shown, code);
    expect(shown.texts()).toContain(said);
    expect(text('pay-buzzer')).toBe('7');
    expect(shown.has('member-chip')).toBe(false);
    expect(shown.has('pay-card')).toBe(true);
  });
});
