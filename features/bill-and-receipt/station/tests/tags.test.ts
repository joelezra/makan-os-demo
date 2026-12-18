// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fill } from '@makan/station/kit';
import { renderKiosk, type RenderedKiosk } from '@makan/station/testing';
import { reviewOrder } from './fixtures.ts';
import { copy } from '../copy.ts';

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
  vi.useRealTimers();
});

/** A guest's order walked to the bill and on to the buzzer and clip step; `bowls` 2 adds a second bowl, lifted between. */
async function onTagsStep(language?: 'zh' | 'ms', bowls: 1 | 2 = 1): Promise<RenderedKiosk> {
  kiosk = await renderKiosk();
  const shown = kiosk;
  if (language !== undefined) await shown.press(`language-${language}`);
  await shown.press('start');
  await shown.press('dining-dine-in');
  const [base] = shown.testIDs('base-');
  if (base === undefined) throw new Error('the sample menu has no base');
  await shown.press(base);
  const [spice] = shown.testIDs('spice-');
  if (spice === undefined) throw new Error('the sample menu has no spice');
  await shown.press(spice);
  shown.station.devices.scale.place(486);
  await shown.settle();
  // The bowl sheet (the order page of 2026-11-17) closes on Add to order; the page before it had none.
  if (shown.has('bowl-add')) await shown.press('bowl-add');
  // Any pop-up the order page raises after a bowl (a drink offered) is answered no.
  for (const no of ['offer-no'].filter((id) => shown.has(id))) await shown.press(no);
  if (bowls === 2) {
    shown.station.devices.scale.place(0);
    await shown.settle();
    const [, collagen] = shown.testIDs('base-');
    if (collagen === undefined) throw new Error('the sample menu has no second soup');
    await shown.press(collagen);
    shown.station.devices.scale.place(380);
    await shown.settle();
    await shown.press('bowl-add');
  }
  await reviewOrder(shown);
  await shown.press('continue');
  return shown;
}

/** The step with its one-second clock (the wait before typing) under the test's hand. */
async function onTagsStepTimed(): Promise<RenderedKiosk> {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  return onTagsStep();
}

/** Let that clock run `seconds` on. */
async function pass(shown: RenderedKiosk, seconds: number): Promise<void> {
  await act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
  await shown.settle();
}

/** Really wait (the 1.5 s before the page goes on to payment by itself). */
async function waitFor(shown: RenderedKiosk, ms: number): Promise<void> {
  await act(() => new Promise((done) => setTimeout(done, ms)));
  await shown.settle();
}

const text = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.textContent ?? '';

async function scan(shown: RenderedKiosk, code: string): Promise<void> {
  shown.station.devices.scanner.scan(code);
  await shown.settle();
}

/** What the clip row of the order's one bowl says before it is scanned. */
const clipFor1 = fill(copy.en.clipFor, { n: 1, name: 'Kampong Mala Soup' });

const disabled = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.getAttribute('aria-disabled') === 'true';

describe('bill-and-receipt kiosk, the buzzer and the clip on one page', () => {
  it('asks for the buzzer first and the clip next, with no Pay until both are set', async () => {
    const shown = await onTagsStep();
    expect(shown.texts()).toContain(copy.en.tagsTitle);
    expect(shown.texts()).toContain(copy.en.buzzerHead);
    expect(shown.texts()).toContain(clipFor1);
    expect(shown.texts()).toContain(copy.en.scanNow);
    expect(shown.texts()).toContain(copy.en.nextStep);
    expect(shown.has('scan-demo-buzzer')).toBe(true);
    expect(shown.has('pay')).toBe(false);
    await scan(shown, 'KM-BZ-DMBZ00000007');
    expect(text('buzzer-number')).toBe('7');
    expect(shown.texts()).toContain(copy.en.buzzerDone);
    expect(shown.texts()).not.toContain(copy.en.nextStep);
    expect(shown.has('scan-demo-clip')).toBe(true);
    expect(shown.has('pay')).toBe(false);
    await shown.press('buzzer-change');
    expect(shown.texts()).toContain(copy.en.buzzerHead);
    await scan(shown, 'KM-CL-DMCC00000003');
    expect(text('clip-1-number')).toBe('3');
    expect(shown.has('scan-demo-buzzer')).toBe(true);
    expect(shown.has('pay')).toBe(false);
    await scan(shown, 'KM-BZ-DMBZ00000007');
    expect(shown.has('pay')).toBe(true);
    expect(shown.texts().filter((each) => each === copy.en.buzzerHead || each === clipFor1 || each === copy.en.scanNow)).toEqual([]);
  });

  it('reads a scanned code in any case, and the code decides which tag it sets and the number it shows', async () => {
    const shown = await onTagsStep();
    await scan(shown, 'km-cl-dmcc00000012');
    await scan(shown, 'Km-Bz-dmbz00000007');
    expect(text('buzzer-number')).toBe('7');
    expect(text('clip-1-number')).toBe('12');
    await scan(shown, 'KM-BZ-DMBZ00000020');
    expect(text('buzzer-number')).toBe('20');
  });

  it.each([
    ['an old number sticker', 'KM-BZ-7', copy.en.buzzerNotHere],
    ['a buzzer code the outlet does not hold', 'KM-BZ-7K2M9QXA4T0B', copy.en.buzzerNotHere],
    ['a clip code the outlet does not hold', 'KM-CL-7K2M9QXA4T0B', copy.en.clipNotHere],
  ])('refuses %s in plain words and sets nothing', async (_, code, said) => {
    const shown = await onTagsStep();
    await scan(shown, code);
    expect(shown.texts()).toContain(said);
    expect(shown.has('buzzer-number')).toBe(false);
    expect(shown.has('clip-1-number')).toBe(false);
  });

  it('with both set here, shows both ticks and then goes on to payment by itself', async () => {
    const shown = await onTagsStep();
    await scan(shown, 'KM-BZ-DMBZ00000007');
    await scan(shown, 'KM-CL-DMCC00000003');
    expect(shown.has('pay')).toBe(true);
    expect(shown.texts()).not.toContain(copy.en.payTitle);
    await waitFor(shown, 1700);
    expect(shown.texts()).toContain(copy.en.payTitle);
    // Back from payment: the numbers are kept, Pay is there, and the page stays until the diner says so.
    await shown.press('back');
    expect(text('buzzer-number')).toBe('7');
    await waitFor(shown, 1700);
    expect(shown.has('buzzer-change')).toBe(true);
    await shown.press('pay');
    expect(shown.texts()).toContain(copy.en.payTitle);
  });

  it('a diner who changes one after both were set is not sent on: Pay waits for their tap', async () => {
    const shown = await onTagsStep();
    await scan(shown, 'KM-BZ-DMBZ00000007');
    await scan(shown, 'KM-CL-DMCC00000003');
    await shown.press('clip-1-change');
    await scan(shown, 'KM-CL-DMCC00000004');
    await waitFor(shown, 1700);
    expect(text('clip-1-number')).toBe('4');
    expect(shown.has('pay')).toBe(true);
  });
});

describe('bill-and-receipt kiosk, typing a buzzer or clip number', () => {
  it('offers no way to type at first: it counts down 10 seconds with nothing scanned, then Type the number appears', async () => {
    const shown = await onTagsStepTimed();
    expect(shown.has('tag-type')).toBe(false);
    expect(shown.texts()).toContain(fill(copy.en.cannotScan, { n: 10 }));
    await pass(shown, 9);
    expect(shown.has('tag-type')).toBe(false);
    expect(shown.texts()).toContain(fill(copy.en.cannotScan, { n: 1 }));
    await pass(shown, 1);
    expect(shown.has('tag-type')).toBe(true);
    expect(shown.texts()).toContain(copy.en.typeNumber);
  });

  it('a scan that sets nothing keeps the 10 seconds running, so a damaged code still gets Type the number', async () => {
    const shown = await onTagsStepTimed();
    await pass(shown, 4);
    await scan(shown, 'https://example.com/x');
    await pass(shown, 3);
    await scan(shown, 'https://example.com/x');
    await pass(shown, 2);
    expect(shown.has('tag-type')).toBe(false);
    expect(shown.texts()).toContain(fill(copy.en.cannotScan, { n: 1 }));
    await pass(shown, 1);
    expect(shown.has('tag-type')).toBe(true);
    expect(shown.texts()).toContain(copy.en.unknownTag);
  });

  it('a scan that sets a buzzer or a clip starts the 10 seconds again', async () => {
    const shown = await onTagsStepTimed();
    await pass(shown, 10);
    expect(shown.has('tag-type')).toBe(true);
    await scan(shown, 'KM-BZ-DMBZ00000007');
    expect(shown.has('tag-type')).toBe(false);
    expect(shown.texts()).toContain(fill(copy.en.cannotScan, { n: 10 }));
    await pass(shown, 6);
    await scan(shown, 'KM-BZ-DMBZ00000008');
    await pass(shown, 6);
    expect(shown.has('tag-type')).toBe(false);
    await pass(shown, 4);
    expect(shown.has('tag-type')).toBe(true);
  });

  it('a clip refused because another bowl has it does not start the 10 seconds again', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const shown = await onTagsStep(undefined, 2);
    await scan(shown, 'KM-BZ-DMBZ00000007');
    await scan(shown, 'KM-CL-DMCC00000012');
    await pass(shown, 6);
    await scan(shown, 'KM-CL-DMCC00000012');
    expect(shown.texts()).toContain(fill(copy.en.clipTaken, { n: 12, b: 1 }));
    await pass(shown, 3);
    expect(shown.has('tag-type')).toBe(false);
    await pass(shown, 1);
    expect(shown.has('tag-type')).toBe(true);
  });

  it('the next step starts its own 10 seconds', async () => {
    const shown = await onTagsStepTimed();
    await pass(shown, 10);
    expect(shown.has('tag-type')).toBe(true);
    await scan(shown, 'KM-BZ-DMBZ00000007');
    expect(shown.has('tag-type')).toBe(false);
    expect(shown.texts()).toContain(fill(copy.en.cannotScan, { n: 10 }));
  });

  it('a scanner that does not answer opens typing at once and says so', async () => {
    kiosk = await renderKiosk();
    const shown = kiosk;
    shown.station.devices.scanner.arm('no-scanner');
    await shown.press('start');
    await shown.press('dining-dine-in');
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    await shown.press(base);
    const [spice] = shown.testIDs('spice-');
    if (spice === undefined) throw new Error('the sample menu has no spice');
    await shown.press(spice);
    shown.station.devices.scale.place(486);
    await shown.settle();
    if (shown.has('bowl-add')) await shown.press('bowl-add');
    for (const no of ['offer-no'].filter((id) => shown.has(id))) await shown.press(no);
    await reviewOrder(shown);
    await shown.press('continue');
    expect(shown.texts()).toContain(copy.en.scannerOff);
    expect(shown.has('tag-type')).toBe(true);
  });

  it('takes a number typed on the pad for the step it asks for, from 1 to 999', async () => {
    const shown = await onTagsStepTimed();
    await pass(shown, 10);
    await shown.press('tag-type');
    expect(shown.texts()).toContain(copy.en.typeBuzzer);
    await shown.press('pad-0');
    expect(disabled('tag-use')).toBe(true);
    await shown.press('pad-1');
    await shown.press('pad-2');
    await shown.press('tag-use');
    expect(shown.has('tag-digits')).toBe(false);
    expect(text('buzzer-number')).toBe('12');
    // The clip's turn: its own 10 seconds first.
    expect(shown.has('tag-type')).toBe(false);
    await pass(shown, 10);
    await shown.press('tag-type');
    expect(shown.texts()).toContain(copy.en.typeClip);
    await shown.press('pad-5');
    await shown.press('tag-cancel');
    expect(shown.texts()).toContain(clipFor1);
    await shown.press('tag-type');
    await shown.press('pad-5');
    await shown.press('tag-use');
    expect(text('clip-1-number')).toBe('5');
    expect(shown.has('pay')).toBe(true);
  });

  it('says to type a number from 1 to 999 once the digits typed can only be 000', async () => {
    const shown = await onTagsStepTimed();
    await pass(shown, 10);
    await shown.press('tag-type');
    await shown.press('pad-0');
    await shown.press('pad-0');
    expect(shown.texts()).not.toContain(copy.en.tagOutOfRange);
    await shown.press('pad-0');
    expect(shown.texts()).toContain(copy.en.tagOutOfRange);
    expect(disabled('tag-use')).toBe(true);
    await shown.press('pad-back');
    expect(shown.texts()).not.toContain(copy.en.tagOutOfRange);
  });
});

describe('bill-and-receipt kiosk, the buzzer and clip step and the rest of the order', () => {
  it.each([
    ['a voucher card', 'KMV-7Q4M2K9XHR', copy.en.voucherHere],
    ['an unknown code', 'KM-XX-7', copy.en.unknownTag],
    ['a link', 'https://example.com/x', copy.en.unknownTag],
  ])('%s here gets one plain line, sets nothing, and the order carries on', async (_, code, said) => {
    const shown = await onTagsStep();
    await scan(shown, code);
    expect(shown.texts()).toContain(said);
    expect(shown.has('member-chip')).toBe(false);
    expect(shown.has('pay')).toBe(false);
    expect(shown.has('buzzer-number')).toBe(false);
    await scan(shown, 'KM-BZ-DMBZ00000001');
    expect(shown.texts()).not.toContain(said);
    expect(text('buzzer-number')).toBe('1');
  });

  it('shows what there is to pay', async () => {
    const shown = await onTagsStep();
    expect(shown.texts()).toContain(copy.en.toPay);
    expect(text('tags-amount')).toMatch(/^RM\d+\.\d{2}$/);
  });

  it('Back returns to the order page with the bill sheet, and the tags set are kept', async () => {
    const shown = await onTagsStep();
    await scan(shown, 'KM-BZ-DMBZ00000009');
    await shown.press('back');
    expect(shown.has('bill-sheet')).toBe(true);
    await shown.press('continue');
    expect(text('buzzer-number')).toBe('9');
  });

  it('says it in the language the diner picked', async () => {
    const shown = await onTagsStep('zh');
    expect(shown.texts()).toContain(copy.zh.tagsTitle);
    expect(shown.texts()).toContain(copy.zh.buzzerHead);
    await scan(shown, 'KM-BZ-DMBZ00000008');
    expect(text('buzzer-number')).toBe('8');
    expect(shown.texts()).toContain(copy.zh.buzzerDone);
  });
});
