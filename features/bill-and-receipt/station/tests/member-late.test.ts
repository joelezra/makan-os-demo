// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { renderKiosk, type RenderedKiosk } from '@makan/station/testing';
import { copy } from '../copy.ts';

/** A member pass of the shape the member page's QR carries (crm MEMBER_PASS_PATTERN); test data. */
const PASS = 'Qx7Zp2Vw9Kr4Tb8Ny3Lm6Hd1Fg5Js0AcUe';
/** Every run of 4 characters of the pass: none may ever be drawn or named. */
const PASS_RUNS = Array.from({ length: PASS.length - 3 }, (_, at) => PASS.slice(at, at + 4));

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

async function scan(shown: RenderedKiosk, code: string): Promise<void> {
  shown.station.devices.scanner.scan(code);
  await shown.settle();
}

function expectNoPass(): void {
  const drawn = document.body.innerHTML;
  expect(PASS_RUNS.filter((run) => drawn.includes(run))).toEqual([]);
}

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

const toast = () => document.querySelector('[data-testid="toast"]')?.textContent ?? '';
const billStatus = () => document.querySelector('[data-testid="bill-status"]')?.textContent ?? null;

/** From the order page to the bill sheet, as a diner does now: the bowl on the scale is added first (Add to order in its sheet, the drink offer turned down), then the bill opens. */
async function toBill(shown: RenderedKiosk): Promise<void> {
  // A QR member is asked once whether to use a voucher (vouchers.test.ts): not now.
  if (shown.has('voucher-prompt')) await shown.press('offer-no');
  if (shown.has('bowl-sheet')) await shown.press('bowl-add');
  if (shown.has('drink-offer')) await shown.press('offer-no');
  await shown.press('review');
}

describe('bill-and-receipt kiosk, a member QR scanned while ordering', () => {
  it('on the order page puts the member on the order: a toast says so, the bill line says Member, no character of the pass', async () => {
    const shown = await onOrderPage();
    await scan(shown, PASS);
    expect(toast()).toBe(copy.en.memberAdded);
    expect(shown.has('voucher-prompt')).toBe(true);
    await toBill(shown);
    expect(billStatus()).toContain(copy.en.billAsMember);
    expectNoPass();
  });

  it('a guest bill says Guest beside the order type', async () => {
    const shown = await onOrderPage();
    await toBill(shown);
    expect(shown.has('bill-sheet')).toBe(true);
    expect(billStatus()).toContain(copy.en.billGuest);
  });

  it('the bill has one line with the order type and the member status', async () => {
    const shown = await onOrderPage();
    await scan(shown, PASS);
    await toBill(shown);
    expect(document.querySelectorAll('[data-testid="bill-status"]')).toHaveLength(1);
    expect(billStatus()).toContain(copy.en.dineIn);
    expect(billStatus()).not.toContain(copy.en.billGuest);
  });

  it('a second scan says a member is already on the order, and changes nothing', async () => {
    const shown = await onOrderPage();
    await scan(shown, PASS);
    await scan(shown, PASS);
    expect(toast()).toBe(copy.en.memberAlready);
    await toBill(shown);
    expect(billStatus()).toContain(copy.en.billAsMember);
  });

  it("works over the bowl's sheet, and the bill shows it", async () => {
    const shown = await onOrderPage();
    expect(shown.has('bowl-sheet')).toBe(true);
    await scan(shown, PASS);
    expect(toast()).toBe(copy.en.memberAdded);
    await toBill(shown);
    expect(billStatus()).toContain(copy.en.billAsMember);
    await scan(shown, PASS);
    expect(toast()).toBe(copy.en.memberAlready);
  });

  it('on the bill sheet puts the member on the order and the bill shows it', async () => {
    const shown = await onOrderPage();
    await toBill(shown);
    expect(billStatus()).toContain(copy.en.billGuest);
    await scan(shown, PASS);
    expect(toast()).toBe(copy.en.memberAdded);
    expect(billStatus()).toContain(copy.en.billAsMember);
  });

  it('on the buzzer step puts the member on the order and stays on the step', async () => {
    const shown = await onOrderPage();
    await toBill(shown);
    await shown.press('continue');
    await scan(shown, PASS);
    expect(shown.has('buzzer')).toBe(true);
    expect(toast()).toBe(copy.en.memberAdded);
    await shown.press('back');
    expect(billStatus()).toContain(copy.en.billAsMember);
    expectNoPass();
  });

  it('on the pay screen is refused in plain words: payment has started, and nothing changes', async () => {
    const shown = await onOrderPage();
    await toBill(shown);
    await shown.press('continue');
    await scan(shown, 'KM-BZ-DMBZ00000007');
    await scan(shown, 'KM-CL-DMCC00000012');
    await shown.press('pay');
    expect(shown.has('pay-card')).toBe(true);
    await scan(shown, PASS);
    expect(toast()).toBe(copy.en.memberTooLate);
    expect(shown.has('pay-card')).toBe(true);
    await shown.press('back');
    await shown.press('back');
    expect(shown.has('bill-sheet')).toBe(true);
    expect(billStatus()).toContain(copy.en.billGuest);
    expectNoPass();
  });

  it('says it in the language the diner picked', async () => {
    kiosk = await renderKiosk();
    const shown = kiosk;
    await shown.press('language-zh');
    await shown.press('start');
    await shown.press('dining-dine-in');
    await scan(shown, PASS);
    expect(toast()).toBe(copy.zh.memberAdded);
  });
});
