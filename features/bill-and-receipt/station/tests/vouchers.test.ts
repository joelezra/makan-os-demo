// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatMoney } from '@makan/station/kit';
import { renderKiosk, type RenderedKiosk } from '@makan/station/testing';
import { drafts } from '../../domain/index.ts';
import { copy } from '../copy.ts';
import type { DraftRow } from '../order-state.ts';
import { DEMO_VOUCHERS, demoMemberVouchers } from '../member-vouchers.ts';

/**
 * A member's vouchers at the kiosk (Joel's voucher UX, 2026-11-18): asked
 * after the member QR, confirmed in a pop-up, then a chip in the top right
 * that tracks the minimum. Sample menu: every soup RM 3.50 per 50 g, so 300 g
 * is RM 21.00 and 486 g RM 34.02. The demo member holds the RM10 Cash Voucher
 * (no minimum) and RM10 off dine in (RM 30.00 food only, dine in only).
 */

/** A member pass of the shape the member page's QR carries (crm MEMBER_PASS_PATTERN); test data. */
const PASS = 'Qx7Zp2Vw9Kr4Tb8Ny3Lm6Hd1Fg5Js0AcUe';
const [NO_MINIMUM, DINE_IN_ONLY, , BY_WEIGHT] = DEMO_VOUCHERS;
if (NO_MINIMUM === undefined || DINE_IN_ONLY === undefined || BY_WEIGHT === undefined) throw new Error('the demo member holds four vouchers');

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
  demoMemberVouchers.forget();
});

const textOf = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.textContent ?? '';
/** Money as the kiosk says it in Malaysia. */
const rm = (sen: number) => formatMoney('MY', sen);
const fill = (word: string, holes: Readonly<Record<string, string | number>>) => word.replace(/\{(\w+)\}/g, (_, hole: string) => String(holes[hole]));

async function onOrderPage(): Promise<RenderedKiosk> {
  kiosk = await renderKiosk();
  const shown = kiosk;
  await shown.press('start');
  await shown.press('dining-dine-in');
  shown.station.devices.scanner.scan(PASS);
  await shown.settle();
  return shown;
}

/** Pick a voucher from the prompt and say Yes. */
async function useVoucher(shown: RenderedKiosk, voucherId: string): Promise<void> {
  await shown.press(`voucher-${voucherId}`);
  await shown.press('voucher-yes');
}

/** A soup and its spice level on the draft, the bowl at these grams on the scale; the drink offered after it taken, or not. */
async function bowlOf(shown: RenderedKiosk, grams: number, drink = false): Promise<void> {
  const [base] = shown.testIDs('base-');
  if (base === undefined) throw new Error('the sample menu has no base');
  await shown.press(base);
  const [spice] = shown.testIDs('spice-');
  if (spice === undefined) throw new Error('the sample menu has no spice');
  await shown.press(spice);
  shown.station.devices.scale.place(grams);
  await shown.settle();
  await shown.press('bowl-add');
  const [offered] = shown.testIDs('offer-').filter((id) => id !== 'offer-no');
  if (drink && offered === undefined) throw new Error('the sample menu offers no drink');
  await shown.press(drink && offered !== undefined ? offered : 'offer-no');
}

async function draftOf(shown: RenderedKiosk): Promise<DraftRow | undefined> {
  const [row] = [...(await shown.station.executor.rows(drafts)).values()] as DraftRow[];
  return row;
}

async function discountOf(shown: RenderedKiosk) {
  return (await draftOf(shown))?.discount ?? null;
}

describe('bill-and-receipt kiosk, a member uses a voucher', () => {
  it('after the member QR, asks whether to use one, with each voucher as a card and Not now', async () => {
    const shown = await onOrderPage();
    expect(shown.has('voucher-prompt')).toBe(true);
    expect(textOf('voucher-prompt')).toContain(fill(copy.en.voucherAsk, { n: DEMO_VOUCHERS.length }));
    expect(shown.testIDs('voucher-0')).toEqual(DEMO_VOUCHERS.map((voucher) => `voucher-${voucher.voucherId}`));
    expect(textOf(`voucher-${DINE_IN_ONLY.voucherId}`)).toContain(fill(copy.en.voucherMinFood, { min: rm(3000) }));
    await shown.press('offer-no');
    expect(shown.has('voucher-prompt')).toBe(false);
    expect(shown.has('voucher-chip')).toBe(false);
  });

  it('picking one asks to confirm in the middle, with its minimum and food only; No puts nothing on the bill', async () => {
    const shown = await onOrderPage();
    await shown.press(`voucher-${DINE_IN_ONLY.voucherId}`);
    expect(shown.has('voucher-confirm')).toBe(true);
    expect(textOf('voucher-confirm')).toContain(fill(copy.en.voucherSelected, { benefit: `${rm(1000)} off` }));
    expect(textOf('voucher-confirm')).toContain(fill(copy.en.confirmMinFood, { min: rm(3000) }));
    await shown.press('voucher-no');
    expect(shown.has('voucher-confirm')).toBe(false);
    expect(await discountOf(shown)).toBeNull();
  });

  it('Yes puts the voucher on the draft with its held terms and shows the chip saying how much more the minimum needs', async () => {
    const shown = await onOrderPage();
    await useVoucher(shown, DINE_IN_ONLY.voucherId);
    expect(shown.has('voucher-confirm')).toBe(false);
    expect(await discountOf(shown)).toMatchObject({ kind: 'voucher', voucher: { voucherId: DINE_IN_ONLY.voucherId, minSpendSen: 3000, foodOnly: true, orderTypes: ['dine in'] }, reached: false });
    expect(textOf('voucher-chip')).toContain(fill(copy.en.addMoreFood, { amount: rm(3000) }));
    await bowlOf(shown, 300);
    expect(textOf('voucher-chip')).toContain(fill(copy.en.addMoreFood, { amount: rm(900) }));
  });

  it('drinks do not move a food-only bar; the minimum reached unlocks it, and falling below on the bill asks before the bill opens again', async () => {
    const shown = await onOrderPage();
    await useVoucher(shown, DINE_IN_ONLY.voucherId);
    await bowlOf(shown, 300, true);
    expect((await draftOf(shown))?.lines).toHaveLength(1);
    expect(textOf('voucher-chip')).toContain(fill(copy.en.addMoreFood, { amount: rm(900) }));
    // A second 300 g bowl (the first lifted off first) makes RM 42.00 of food, over RM 30.00: bowls added count, never the reading on the scale alone.
    shown.station.devices.scale.place(0);
    await shown.settle();
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    await shown.press(base);
    const [spice] = shown.testIDs('spice-');
    if (spice === undefined) throw new Error('the sample menu has no spice');
    await shown.press(spice);
    shown.station.devices.scale.place(300);
    await shown.settle();
    await shown.press('bowl-add');
    expect(textOf('voucher-chip')).toContain(fill(copy.en.chipUnlocked, { benefit: `${rm(1000)} off` }));
    // The second bowl taken off the bill: the order falls below the minimum, the chip says so, and the minimum pop-up asks, as Review does.
    await shown.press('review');
    await shown.press('remove-bowl-2');
    expect(textOf('voucher-chip')).toContain(fill(copy.en.addMoreFood, { amount: rm(900) }));
    expect(shown.has('voucher-minimum')).toBe(true);
  });

  it('a minimum by weight says how many grams more, counting every bowl, and unlocks once the bowls reach it', async () => {
    const shown = await onOrderPage();
    await useVoucher(shown, BY_WEIGHT.voucherId);
    await bowlOf(shown, 380);
    expect(textOf('voucher-chip')).toContain(fill(copy.en.addMoreGrams, { grams: 220 }));
    shown.station.devices.scale.place(0);
    await shown.settle();
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    await shown.press(base);
    const [spice] = shown.testIDs('spice-');
    if (spice === undefined) throw new Error('the sample menu has no spice');
    await shown.press(spice);
    shown.station.devices.scale.place(230);
    await shown.settle();
    await shown.press('bowl-add');
    expect(textOf('voucher-chip')).toContain(fill(copy.en.chipUnlocked, { benefit: `${rm(1000)} off` }));
  });

  it('the chip shows over the open bowl sheet, drawn above it, and takes no tap while the sheet is up', async () => {
    const shown = await onOrderPage();
    await useVoucher(shown, DINE_IN_ONLY.voucherId);
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    await shown.press(base);
    shown.station.devices.scale.place(486);
    await shown.settle();
    expect(textOf('voucher-chip')).toContain(fill(copy.en.addMoreFood, { amount: rm(3000) }));
    const sheet = document.querySelector('[data-testid="bowl-sheet"]');
    const chip = document.querySelector('[data-testid="voucher-chip"]');
    if (sheet === null || chip === null) throw new Error('the bowl sheet and the chip are both shown');
    expect(sheet.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sheet.contains(chip)).toBe(false);
    await shown.press('voucher-chip');
    expect(shown.has('voucher-details')).toBe(false);
    expect(shown.has('bowl-sheet')).toBe(true);
  });

  it('a voucher with no minimum shows its saving straight away, and the bill takes it off', async () => {
    const shown = await onOrderPage();
    await useVoucher(shown, NO_MINIMUM.voucherId);
    expect(textOf('voucher-chip')).toContain(`${rm(1000)} off`);
    await bowlOf(shown, 486);
    await shown.press('review');
    expect(textOf('bill-discount')).toContain(`- ${rm(1000)}`);
    expect(textOf('bill-subtotal')).toBe(rm(2402));
  });

  it('the pay page asks for the amount after the voucher', async () => {
    const shown = await onOrderPage();
    await useVoucher(shown, NO_MINIMUM.voucherId);
    await bowlOf(shown, 486);
    await shown.press('review');
    await shown.press('continue');
    shown.station.devices.scanner.scan('KM-BZ-DMBZ00000007');
    await shown.settle();
    shown.station.devices.scanner.scan('KM-CL-DMCC00000012');
    await shown.settle();
    // The bill's due after the voucher, rounded to 5 sen as the terminal is asked for it (RM 24.02 to RM 24.00).
    expect(shown.texts()).toContain(rm(2400));
    expect(shown.texts()).not.toContain(rm(3400));
    await shown.press('pay');
    expect(shown.texts()).toContain(rm(2400));
    expect(shown.texts()).not.toContain(rm(3400));
  });

  it('Review before the minimum asks: Add more stays on the menu, Pay without voucher opens the bill without it', async () => {
    const shown = await onOrderPage();
    await useVoucher(shown, DINE_IN_ONLY.voucherId);
    await bowlOf(shown, 300);
    await shown.press('review');
    expect(shown.has('voucher-minimum')).toBe(true);
    expect(textOf('voucher-minimum')).toContain(copy.en.minNotReached);
    expect(textOf('voucher-minimum')).toContain(fill(copy.en.addMoreFood, { amount: rm(900) }));
    expect(textOf('minimum-keep')).toBe(copy.en.addMoreItems);
    expect(textOf('minimum-remove')).toBe(copy.en.payWithoutVoucher);
    await shown.press('minimum-keep');
    expect(shown.has('voucher-minimum')).toBe(false);
    expect(shown.has('bill-sheet')).toBe(false);
    await shown.press('review');
    await shown.press('minimum-remove');
    expect(shown.has('bill-sheet')).toBe(true);
    expect(shown.has('bill-discount')).toBe(false);
    expect(await discountOf(shown)).toBeNull();
  });

  it('removing a bowl on the bill that takes the order under the minimum asks first, as Review does, and keeps the voucher', async () => {
    const shown = await onOrderPage();
    await useVoucher(shown, DINE_IN_ONLY.voucherId);
    await bowlOf(shown, 300);
    shown.station.devices.scale.place(0);
    await shown.settle();
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    await shown.press(base);
    const [spice] = shown.testIDs('spice-');
    if (spice === undefined) throw new Error('the sample menu has no spice');
    await shown.press(spice);
    shown.station.devices.scale.place(200);
    await shown.settle();
    await shown.press('bowl-add');
    // RM 21.00 and RM 14.00: past the RM 30.00 minimum, so the bill opens with the voucher on it.
    await shown.press('review');
    expect(shown.has('voucher-minimum')).toBe(false);
    expect(textOf('bill-discount')).toContain(`- ${rm(1000)}`);
    // The second bowl off leaves RM 21.00, short of the minimum: the pop-up asks before any bill opens.
    await shown.press('remove-bowl-2');
    expect(shown.has('bill-sheet')).toBe(false);
    expect(shown.has('voucher-minimum')).toBe(true);
    expect(textOf('voucher-minimum')).toContain(fill(copy.en.addMoreFood, { amount: rm(900) }));
    expect((await discountOf(shown))?.kind).toBe('voucher');
    await shown.press('minimum-remove');
    expect(shown.has('bill-sheet')).toBe(true);
    expect(shown.has('bill-discount')).toBe(false);
    expect(await discountOf(shown)).toBeNull();
  });

  it('removing a bowl on the bill that keeps the order past the minimum opens the bill again with the voucher', async () => {
    const shown = await onOrderPage();
    await useVoucher(shown, DINE_IN_ONLY.voucherId);
    await bowlOf(shown, 500);
    shown.station.devices.scale.place(0);
    await shown.settle();
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    await shown.press(base);
    const [spice] = shown.testIDs('spice-');
    if (spice === undefined) throw new Error('the sample menu has no spice');
    await shown.press(spice);
    shown.station.devices.scale.place(200);
    await shown.settle();
    await shown.press('bowl-add');
    await shown.press('review');
    await shown.press('remove-bowl-2');
    expect(shown.has('voucher-minimum')).toBe(false);
    expect(shown.has('bill-sheet')).toBe(true);
    expect(textOf('bill-discount')).toContain(`- ${rm(1000)}`);
  });

  it('tapping the chip shows the voucher and Remove voucher; removing it says it is saved for next time', async () => {
    const shown = await onOrderPage();
    await useVoucher(shown, DINE_IN_ONLY.voucherId);
    await shown.press('voucher-chip');
    expect(shown.has('voucher-details')).toBe(true);
    expect(textOf('voucher-details')).toContain(copy.en.drinksDontCount);
    await shown.press('voucher-remove');
    expect(shown.has('voucher-chip')).toBe(false);
    expect(textOf('toast')).toBe(copy.en.voucherSaved);
    expect(await discountOf(shown)).toBeNull();
  });

  it('switching to Takeaway with a dine-in-only voucher asks: Stay dine in keeps both, Remove voucher switches and removes it', async () => {
    const shown = await onOrderPage();
    await useVoucher(shown, DINE_IN_ONLY.voucherId);
    const execute = vi.spyOn(shown.station.executor, 'execute');
    await shown.press('dining-toggle');
    expect(shown.has('voucher-dining')).toBe(true);
    expect(textOf('voucher-dining')).toContain(copy.en.onlyDineIn);
    await shown.press('dining-stay');
    expect(textOf('dining-chip')).toBe(copy.en.dineIn);
    expect(await discountOf(shown)).not.toBeNull();
    await shown.press('dining-toggle');
    await shown.press('dining-remove');
    expect(textOf('dining-chip')).toBe(copy.en.takeaway);
    expect(shown.has('voucher-chip')).toBe(false);
    expect(execute.mock.calls.filter(([kind]) => kind === 'remove voucher').map(([, body]) => body)).toMatchObject([{ reason: 'order type changed' }]);
  });

  it('offline at checkout the voucher comes off with one plain line, and the order carries on at full price as a guest order', async () => {
    const shown = await onOrderPage();
    await useVoucher(shown, NO_MINIMUM.voucherId);
    await bowlOf(shown, 486);
    await shown.press('review');
    expect(textOf('bill-status')).toContain(copy.en.billAsMember);
    const execute = vi.spyOn(shown.station.executor, 'execute');
    demoMemberVouchers.answerNext('offline');
    await shown.press('continue');
    expect(shown.has('bill-sheet')).toBe(true);
    expect(textOf('bill-sheet')).toContain(copy.en.vouchersOffline);
    expect(textOf('bill-status')).toContain(copy.en.billGuest);
    expect(shown.has('voucher-chip')).toBe(false);
    expect(shown.has('bill-discount')).toBe(false);
    expect(textOf('bill-subtotal')).toBe(rm(3402));
    expect(execute.mock.calls.filter(([kind]) => kind === 'remove voucher').map(([, body]) => body)).toMatchObject([{ reason: 'no link at checkout' }]);
    await shown.press('continue');
    expect(shown.has('bill-sheet')).toBe(false);
  });

  it('revoked by the owner by checkout, the voucher comes off with "This voucher is no longer valid", and the order carries on at full price (kiosk-vouchers.md :654)', async () => {
    const shown = await onOrderPage();
    await useVoucher(shown, NO_MINIMUM.voucherId);
    await bowlOf(shown, 486);
    await shown.press('review');
    const execute = vi.spyOn(shown.station.executor, 'execute');
    demoMemberVouchers.answerNext('revoked');
    await shown.press('continue');
    expect(textOf('bill-sheet')).toContain(copy.en.voucherRevoked);
    expect(textOf('bill-sheet')).not.toContain(copy.en.voucherUsed);
    expect(shown.has('bill-discount')).toBe(false);
    expect(textOf('bill-subtotal')).toBe(rm(3402));
    expect(execute.mock.calls.filter(([kind]) => kind === 'remove voucher').map(([, body]) => body)).toMatchObject([{ reason: 'hold refused' }]);
  });

  it('after an offline checkout a member QR scanned on the bill does not put the member back on', async () => {
    const shown = await onOrderPage();
    await useVoucher(shown, NO_MINIMUM.voucherId);
    await bowlOf(shown, 486);
    await shown.press('review');
    demoMemberVouchers.answerNext('offline');
    await shown.press('continue');
    expect(textOf('bill-status')).toContain(copy.en.billGuest);
    const toastBeforeTheScan = textOf('toast');
    shown.station.devices.scanner.scan(PASS);
    await shown.settle();
    expect(textOf('bill-status')).toContain(copy.en.billGuest);
    expect(textOf('bill-status')).not.toContain(copy.en.billAsMember);
    expect(textOf('toast')).toBe(toastBeforeTheScan);
  });
});
