// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { renderKiosk, type RenderedKiosk } from '@makan/station/testing';
import { ItemDeactivated } from '../../../menu-item-list/domain/index.ts';
import { copy } from '../copy.ts';

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

const text = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.textContent ?? '';

async function onOrderPage(synced: Parameters<typeof renderKiosk>[2] = []): Promise<RenderedKiosk> {
  kiosk = await renderKiosk(undefined, {}, synced);
  await kiosk.press('start');
  await kiosk.press('dining-dine-in');
  return kiosk;
}

/** Weighs a bowl as a diner does (the last one lifted off, this one on the scale), opens the first soup's sheet, picks the first spice level and presses Add to order. */
async function addABowl(shown: RenderedKiosk): Promise<void> {
  shown.station.devices.scale.place(0);
  await shown.settle();
  shown.station.devices.scale.place(486);
  await shown.settle();
  const [base] = shown.testIDs('base-');
  if (base === undefined) throw new Error('the sample menu has no base');
  await shown.press(base);
  const [spice] = shown.testIDs('spice-');
  if (spice === undefined) throw new Error('the sample menu has no spice');
  await shown.press(spice);
  await shown.press('bowl-add');
}

/** The sample menu's drinks, as the drinks category lists them. */
async function drinkIds(shown: RenderedKiosk): Promise<readonly string[]> {
  await shown.press('rail-drinks');
  const ids = shown.testIDs('count-').map((id) => id.slice('count-'.length));
  await shown.press('rail-soup');
  return ids;
}

/** The intent: the first Add to order of an order with no drink offers one. */
describe('bill-and-receipt kiosk, the drink offered after the first bowl', () => {
  it('the first Add to order offers the menu drinks; No thanks closes it with nothing added', async () => {
    const shown = await onOrderPage();
    const drinks = await drinkIds(shown);
    expect(drinks.length).toBeGreaterThan(0);
    await addABowl(shown);
    expect(shown.has('bowl-sheet')).toBe(false);
    expect(shown.has('drink-offer')).toBe(true);
    expect(shown.texts()).toContain(copy.en.offerDrink);
    expect(shown.testIDs('offer-').filter((id) => id !== 'offer-no')).toEqual(drinks.map((id) => `offer-${id}`));
    await shown.press('offer-no');
    expect(shown.has('drink-offer')).toBe(false);
    expect(shown.has('rail-count-drinks')).toBe(false);
  });

  it('picking a drink on the offer puts one of it on the order and closes the offer', async () => {
    const shown = await onOrderPage();
    const [drink] = await drinkIds(shown);
    if (drink === undefined) throw new Error('the sample menu has no drink');
    await addABowl(shown);
    await shown.press(`offer-${drink}`);
    expect(shown.has('drink-offer')).toBe(false);
    expect(text('rail-count-drinks')).toBe('1');
  });

  it('asks once an order: a second Add to order, and Back from the buzzer and clip page, do not ask again', async () => {
    const shown = await onOrderPage();
    await addABowl(shown);
    await shown.press('offer-no');
    await addABowl(shown);
    expect(shown.has('drink-offer')).toBe(false);
    shown.station.devices.scale.place(486);
    await shown.settle();
    await shown.press('review');
    await shown.press('continue');
    await shown.press('back');
    await shown.press('change');
    await addABowl(shown);
    expect(shown.has('drink-offer')).toBe(false);
  });

  it('does not ask when the order already holds a drink', async () => {
    const shown = await onOrderPage();
    const [drink] = await drinkIds(shown);
    if (drink === undefined) throw new Error('the sample menu has no drink');
    await shown.press('rail-drinks');
    const add = document.querySelector<HTMLElement>(`[data-testid="count-${drink}"] [aria-label^="Add one"]`);
    if (add === null) throw new Error('the drink has no Add one');
    add.click();
    await shown.settle();
    expect(text('rail-count-drinks')).toBe('1');
    await shown.press('rail-soup');
    await addABowl(shown);
    expect(shown.has('drink-offer')).toBe(false);
  });

  it('does not ask when the menu has no drinks', async () => {
    const drinks = await drinkIds(await onOrderPage());
    await kiosk?.unmount();
    const shown = await onOrderPage(drinks.map((itemId) => ({ event: ItemDeactivated, payload: { itemId } })));
    await shown.press('rail-drinks');
    expect(shown.testIDs('count-')).toEqual([]);
    await shown.press('rail-soup');
    await addABowl(shown);
    expect(shown.has('bowl-sheet')).toBe(false);
    expect(shown.has('drink-offer')).toBe(false);
  });

  it('asks the next diner again after Start over', async () => {
    const shown = await onOrderPage();
    await addABowl(shown);
    await shown.press('offer-no');
    await shown.press('start-over');
    await shown.settle();
    await shown.press('start');
    await shown.press('dining-dine-in');
    await addABowl(shown);
    expect(shown.has('drink-offer')).toBe(true);
  });
});
