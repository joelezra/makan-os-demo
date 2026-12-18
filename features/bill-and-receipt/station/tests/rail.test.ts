// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { renderKiosk, type RenderedKiosk } from '@makan/station/testing';
import { copy } from '../copy.ts';

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

const text = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.textContent ?? '';
const chosen = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.getAttribute('aria-selected') === 'true';

async function onOrderPage(): Promise<RenderedKiosk> {
  kiosk = await renderKiosk();
  await kiosk.press('start');
  await kiosk.press('dining-dine-in');
  return kiosk;
}

/**
 * The order page, laid out as the client's reference kiosk (Joel 2026-11-15):
 * an ad banner across the top, the categories with a picture each down the
 * left side, and the chosen category's items beside them.
 */
describe('bill-and-receipt kiosk, the order page', () => {
  it('shows the ad banner and the three categories, Soup first and chosen', async () => {
    const shown = await onOrderPage();
    expect(shown.has('ad-banner')).toBe(true);
    expect(shown.testIDs('rail-')).toEqual(['rail-soup', 'rail-snacks', 'rail-drinks']);
    expect([text('rail-soup'), text('rail-snacks'), text('rail-drinks')]).toEqual([copy.en.soup, copy.en.snacks, copy.en.drinks]);
    expect(chosen('rail-soup')).toBe(true);
  });

  it('Soup holds the four soups; the snacks and beverages wait behind their categories', async () => {
    const shown = await onOrderPage();
    expect(shown.testIDs('base-')).toHaveLength(4);
    expect(shown.testIDs('spice-')).toHaveLength(0);
    expect(shown.testIDs('count-')).toHaveLength(0);
    await shown.press('rail-snacks');
    expect(chosen('rail-snacks')).toBe(true);
    expect(shown.testIDs('count-')).toHaveLength(2);
    expect(shown.testIDs('base-')).toHaveLength(0);
    expect(shown.texts()).toEqual(expect.arrayContaining(['Lotus Root', 'Potato Chips']));
    await shown.press('rail-drinks');
    expect(shown.testIDs('count-')).toHaveLength(4);
    expect(shown.texts()).toEqual(expect.arrayContaining(['Thai Milk Tea', 'Thai Green Milk Tea with Cheese']));
  });

  it('each soup says what it costs: the rate per 50 g, and what the stir-fry adds on top', async () => {
    const shown = await onOrderPage();
    // Money is set with a no-break space after the currency.
    const soups = shown.testIDs('base-').map((testID) => text(testID).replace(/\u00a0/g, ' '));
    expect(soups[0]).toBe('Kampong Mala SoupRM3.50/50g');
    expect(soups[3]).toBe('Kampong Mala Stir-FryRM3.50/50g + RM3.00');
  });

  it('a category says how many of its items are in the order, and keeps saying it from another category', async () => {
    const shown = await onOrderPage();
    expect(shown.has('rail-count-snacks')).toBe(false);
    await shown.press('rail-snacks');
    const [snack] = shown.testIDs('count-');
    if (snack === undefined) throw new Error('the sample menu has no snack');
    const add = document.querySelector<HTMLElement>(`[data-testid="${snack}"] [aria-label^="Add one"]`);
    if (add === null) throw new Error('the snack has no Add one');
    add.click();
    await shown.settle();
    add.click();
    await shown.settle();
    expect(text('rail-count-snacks')).toBe('2');
    await shown.press('rail-soup');
    expect(text('rail-count-snacks')).toBe('2');
    expect(shown.has('rail-count-drinks')).toBe(false);
  });

  it.each([
    ['ms', 'Sup', 'Snek', 'Minuman'],
    ['zh', '汤底', '小吃', '饮料'],
  ] as const)('in %s the categories say %s, %s and %s', async (language, soup, snacks, drinks) => {
    kiosk = await renderKiosk();
    await kiosk.press(`language-${language}`);
    await kiosk.press('start');
    await kiosk.press('dining-dine-in');
    expect([text('rail-soup'), text('rail-snacks'), text('rail-drinks')]).toEqual([soup, snacks, drinks]);
  });
});
