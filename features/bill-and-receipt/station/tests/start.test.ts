// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderKiosk, type RenderedKiosk } from '@makan/station/testing';
import { drafts } from '../../domain/index.ts';
import { copy } from '../copy.ts';

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
  vi.useRealTimers();
});

const text = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.textContent ?? '';
const draftRows = async (shown: RenderedKiosk) => [...(await shown.station.executor.rows(drafts)).values()];

/**
 * The start page is a full-screen ad, the three languages and one prompt: a
 * tap anywhere on it asks dine in or takeaway in a pop-up over it (Joel
 * 2026-11-15, after the client's reference kiosk).
 */
describe('bill-and-receipt kiosk, the start page', () => {
  it('shows the ad, the prompt and the three languages, and a tap on it asks dine in or takeaway over the ad', async () => {
    kiosk = await renderKiosk();
    expect(kiosk.has('ad')).toBe(true);
    expect(kiosk.has('dining-popup')).toBe(false);
    expect(kiosk.texts()).toContain(copy.en.tapStart);
    expect(kiosk.testIDs('language-')).toEqual(['language-en', 'language-ms', 'language-zh']);
    await kiosk.press('start');
    expect(kiosk.testIDs('dining-')).toEqual(['dining-popup', 'dining-dine-in', 'dining-takeaway']);
    expect(kiosk.has('ad')).toBe(true);
    // Nothing is started until the diner answers.
    expect(await draftRows(kiosk)).toEqual([]);
  });

  it('a language picked on the start page is the language of the prompt', async () => {
    kiosk = await renderKiosk();
    await kiosk.press('language-ms');
    expect(kiosk.texts()).toContain(copy.ms.tapStart);
    await kiosk.press('language-zh');
    expect(kiosk.texts()).toContain(copy.zh.tapStart);
  });
});

/**
 * Dine in or takeaway is asked once per order, first (Joel S2, S7): two big
 * cards in the pop-up, and a tap on either starts the order.
 */
describe('bill-and-receipt kiosk, dine in or takeaway', () => {
  it.each([
    ['en', 'Dine in', 'Takeaway'],
    ['ms', 'Makan di sini', 'Bungkus'],
    ['zh', '堂食', '打包'],
  ] as const)('in %s the cards say %s and %s', async (language, dineIn, takeaway) => {
    kiosk = await renderKiosk();
    await kiosk.press(`language-${language}`);
    await kiosk.press('start');
    expect(text('dining-dine-in')).toBe(dineIn);
    expect(text('dining-takeaway')).toBe(takeaway);
  });

  it.each([
    ['dining-takeaway', copy.en.takeaway],
    ['dining-dine-in', copy.en.dineIn],
  ] as const)('a tap on %s starts the order, moves on to the order page, and it says %s', async (card, said) => {
    kiosk = await renderKiosk();
    const shown = kiosk;
    await shown.press('start');
    await shown.press(card);
    expect(await draftRows(shown)).toMatchObject([{ status: 'open' }]);
    expect(shown.testIDs('base-').length).toBeGreaterThan(0);
    expect(text('dining-chip')).toBe(said);
  });

  it('Back closes the pop-up with nothing started', async () => {
    kiosk = await renderKiosk();
    await kiosk.press('start');
    await kiosk.press('back');
    expect(kiosk.has('dining-popup')).toBe(false);
    expect(kiosk.has('ad')).toBe(true);
    expect(await draftRows(kiosk)).toEqual([]);
  });

  it('after Start over the pop-up is closed, and the next diner\'s answer is the one the order page shows', async () => {
    kiosk = await renderKiosk();
    const shown = kiosk;
    await shown.press('start');
    await shown.press('dining-takeaway');
    expect(text('dining-chip')).toBe(copy.en.takeaway);
    await shown.press('start-over');
    expect(shown.has('dining-popup')).toBe(false);
    await shown.press('start');
    await shown.press('dining-dine-in');
    expect(text('dining-chip')).toBe(copy.en.dineIn);
  });

  it('a pop-up left open closes when the kiosk goes idle, so the start ad shows again', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    kiosk = await renderKiosk();
    const shown = kiosk;
    await shown.press('start');
    expect(shown.has('dining-popup')).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(125_000));
    await shown.settle();
    expect(shown.has('dining-popup')).toBe(false);
    expect(shown.has('ad')).toBe(true);
    expect(await draftRows(shown)).toEqual([]);
  });

  it('Start over from the order page ends on the full-screen ad with no pop-up', async () => {
    kiosk = await renderKiosk();
    const shown = kiosk;
    await shown.press('start');
    await shown.press('dining-takeaway');
    await shown.press('start-over');
    await shown.settle();
    expect(shown.has('ad')).toBe(true);
    expect(shown.has('dining-popup')).toBe(false);
  });

  it('a diner who answers and walks away from the order page leaves the full-screen ad with no pop-up', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    kiosk = await renderKiosk();
    const shown = kiosk;
    await shown.press('start');
    await shown.press('dining-dine-in');
    expect(shown.testIDs('base-').length).toBeGreaterThan(0);
    await act(() => vi.advanceTimersByTimeAsync(125_000));
    await shown.settle();
    expect(shown.has('ad')).toBe(true);
    expect(shown.has('dining-popup')).toBe(false);
  });
});
