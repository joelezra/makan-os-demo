// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fill, formatMoney } from '@makan/station/kit';
import { renderKiosk, type RenderedKiosk } from '@makan/station/testing';
import { reviewOrder } from './fixtures.ts';
import { ListingSet } from '../../../menu-catalogue/domain/index.ts';
import { ItemCreated } from '../../../menu-item-list/domain/index.ts';
import { drafts, feature } from '../../domain/index.ts';
import { bowlAmount } from '../../domain/values.ts';
import { copy } from '../copy.ts';

let kiosk: RenderedKiosk | undefined;

const onSale = (itemId: string, name: string, position: number, price: object) => [
  { event: ItemCreated, payload: { itemId, name, code: null, category: null, pieceGrams: null } },
  { event: ListingSet, payload: { itemId, listingId: itemId, price, position, orderSources: ['unattended', 'cashier'], optionGroups: [] } },
];
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
  vi.useRealTimers();
});

/** Idle (120 s, the shell) ends the open order with the reason 'idle', wherever the diner left it. */
describe('station-order.idle-ends', () => {
  const wait = async (ms: number) => {
    await act(() => vi.advanceTimersByTimeAsync(ms));
    await kiosk?.settle();
  };
  const openOrder = async (held: Parameters<typeof renderKiosk>[2] = []) => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    kiosk = await renderKiosk(undefined, undefined, held);
    const shown = kiosk;
    await shown.press('start');
    await shown.press('dining-dine-in');
    const rows = async () => [...(await shown.station.executor.rows(drafts)).values()];
    return { shown, rows };
  };
  const countdown = (shown: RenderedKiosk) => (shown.has('idle-countdown') ? document.querySelector('[data-testid="idle-countdown"]')?.textContent : undefined);

  it('step 1: an open order left 45 s with no input asks "Would you like to continue?" over the order, counting down from 20 s', async () => {
    const { shown } = await openOrder();
    await wait(44_000);
    expect(shown.has('idle-prompt')).toBe(false);
    await wait(2_000);
    expect(shown.has('idle-prompt')).toBe(true);
    expect(shown.texts()).toContain('Would you like to continue?');
    expect(countdown(shown)).toBe('19');
    expect(shown.testIDs('base-').length).toBeGreaterThan(0);
    await wait(9_000);
    expect(countdown(shown)).toBe('10');
  });

  it('step 2: any input keeps the order and starts the idle time again: Continue, a scan, or a new steady weight', async () => {
    const { shown, rows } = await openOrder();
    await wait(46_000);
    await shown.press('idle-continue');
    expect(shown.has('idle-prompt')).toBe(false);
    await wait(44_000);
    expect(shown.has('idle-prompt')).toBe(false);
    await wait(2_000);
    expect(shown.has('idle-prompt')).toBe(true);
    await act(() => {
      shown.station.devices.scanner.scan('KM-BZ-DMBZ00000007');
      return Promise.resolve();
    });
    await wait(1_000);
    expect(shown.has('idle-prompt')).toBe(false);
    await wait(46_000);
    expect(shown.has('idle-prompt')).toBe(true);
    await act(() => {
      shown.station.devices.scale.place(320);
      return Promise.resolve();
    });
    await wait(1_000);
    expect(shown.has('idle-prompt')).toBe(false);
    expect(await rows()).toMatchObject([{ status: 'open', ended: null }]);
  });

  it('step 3: when the countdown reaches 0 the order ends with nothing charged and the start screen is back', async () => {
    const { shown, rows } = await openOrder();
    await wait(64_000);
    expect(await rows()).toMatchObject([{ status: 'open', ended: null }]);
    await wait(2_000);
    expect(await rows()).toMatchObject([{ status: 'ended', ended: 'idle' }]);
    expect(shown.has('idle-prompt')).toBe(false);
    expect(shown.has('start')).toBe(true);
  });

  it("step 5: both times are the outlet's settings: set to 30 s and 10 s, the kiosk asks after 30 s and ends the order 10 s later", async () => {
    const { shown, rows } = await openOrder([{ event: feature.events['station idle times set'], payload: { askAfterSeconds: 30, countdownSeconds: 10, was: { askAfterSeconds: 45, countdownSeconds: 20 } }, atStationOutlet: true }]);
    await wait(29_000);
    expect(shown.has('idle-prompt')).toBe(false);
    await wait(2_000);
    expect(countdown(shown)).toBe('9');
    await wait(8_000);
    expect(await rows()).toMatchObject([{ status: 'open', ended: null }]);
    await wait(2_000);
    expect(await rows()).toMatchObject([{ status: 'ended', ended: 'idle' }]);
    expect(shown.has('start')).toBe(true);
  });
});

describe('bill-and-receipt kiosk, left idle', () => {
  it('a draft the dining answer opened ends as idle when the diner walks away from the order page', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    kiosk = await renderKiosk();
    const shown = kiosk;
    const rows = async () => [...(await shown.station.executor.rows(drafts)).values()];
    await shown.press('start');
    await shown.press('dining-dine-in');
    expect(shown.testIDs('base-').length).toBeGreaterThan(0);
    expect(await rows()).toMatchObject([{ status: 'open', ended: null }]);
    await act(() => vi.advanceTimersByTimeAsync(125_000));
    await shown.settle();
    expect(await rows()).toMatchObject([{ status: 'ended', ended: 'idle' }]);
  });

  it("an Add to order the station refused as the scale flickered says nothing once the scale has settled", async () => {
    kiosk = await renderKiosk();
    const shown = kiosk;
    const { scale } = shown.station.devices;
    await shown.press('start');
    await shown.press('dining-dine-in');
    // A tap on a soup opens the bowl's sheet, which holds the spice levels.
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    await shown.press(base);
    const [spice] = shown.testIDs('spice-');
    if (spice === undefined) throw new Error('the sample menu has no spice');
    await shown.press(spice);
    scale.place(486);
    await shown.settle();
    const execute = vi.spyOn(shown.station.executor, 'execute');
    const add = document.querySelector<HTMLElement>('[data-testid="bowl-add"]');
    if (add === null) throw new Error('no Add to order');
    await act(() => {
      add.click();
      scale.arm('unstable');
      return Promise.resolve();
    });
    await shown.settle();
    const weighs = execute.mock.calls.flatMap(([kind], i): Promise<unknown>[] => {
      const answer = execute.mock.results[i];
      return kind === 'weigh bowl' && answer?.type === 'return' ? [answer.value] : [];
    });
    expect(weighs).toHaveLength(1);
    await expect(weighs[0]).resolves.toMatchObject({ outcome: 'refused', refusal: 'scale not steady' });
    expect(await shown.station.executor.rows(drafts).then((rows) => [...rows.values()])).toMatchObject([{ status: 'open', bowls: [] }]);
    expect(shown.texts()).toContain(copy.en.needSteady);
    scale.arm('stable');
    await shown.settle();
    expect(shown.texts()).not.toContain(copy.en.needSteady);
  });
});

/** A diner with a base and a spice picked, on the order page: what every test below starts from. */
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
  return shown;
}

/** Under range and unplugged are not readings, so no watcher hears them: the kiosk sees them on its scale poll (every 500 ms, the kit's useScale). */
async function nextScalePoll(shown: RenderedKiosk): Promise<void> {
  await act(() => new Promise((done) => setTimeout(done, 600)));
  await shown.settle();
}

const disabled = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.getAttribute('aria-disabled') === 'true';
const text = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.textContent ?? '';

/** Add to order is never on for a reading the station would refuse: a tap always does something (#132 review, L2). */
const sheetText = () => document.querySelector('[data-testid="bowl-sheet"]')?.textContent ?? '';
describe('bill-and-receipt kiosk, a reading out of range', () => {
  it('a reading under zero (the bowl lifted, net of tare) reads as no bowl, never as grams still missing', async () => {
    const shown = await onOrderPage();
    shown.station.devices.scale.place(-50);
    await shown.settle();
    expect(disabled('bowl-add')).toBe(true);
    expect(shown.texts()).toContain(copy.en.warnEmpty);
    expect(shown.texts().some((line) => line.includes('250'))).toBe(false);
  });

  it('a scale under range (the bowl lifted after a tare) asks for staff to re-zero it, prices nothing, and is not "not connected"', async () => {
    const shown = await onOrderPage();
    shown.station.devices.scale.place(486);
    await shown.settle();
    expect(disabled('bowl-add')).toBe(false);
    expect(text('bowl-price')).not.toBe('–');
    shown.station.devices.scale.arm('under-range');
    await nextScalePoll(shown);
    expect(disabled('bowl-add')).toBe(true);
    expect(shown.texts()).toContain(copy.en.scaleRezero);
    expect(shown.texts()).not.toContain(copy.en.scaleOff);
    expect(shown.texts().some((line) => line.includes('486'))).toBe(false);
    expect(text('bowl-price')).toBe('–');
    shown.station.devices.scale.arm('disconnected');
    await nextScalePoll(shown);
    expect(shown.texts()).toContain(copy.en.scaleOff);
    expect(shown.texts()).not.toContain(copy.en.scaleRezero);
  });

  it("a scale that is not connected shows no weight and no price in the bowl's sheet (a dash, never 0 g or RM0.00), and says the scale is not connected, not to put a bowl on it", async () => {
    const shown = await onOrderPage();
    shown.station.devices.scale.place(486);
    await shown.settle();
    shown.station.devices.scale.arm('disconnected');
    await nextScalePoll(shown);
    expect(text('bowl-grams')).toBe('–');
    expect(text('bowl-price')).toBe('–');
    expect(disabled('bowl-add')).toBe(true);
    expect(shown.texts()).toContain(copy.en.scaleOff);
    expect(shown.texts()).not.toContain(copy.en.warnEmpty);
    expect(/\b0 g\b|0\.00/.test(sheetText())).toBe(false);
  });

  it("a scale under range says so in the bowl's sheet, with no weight and no price", async () => {
    const shown = await onOrderPage();
    shown.station.devices.scale.arm('under-range');
    await nextScalePoll(shown);
    expect(text('bowl-grams')).toBe('–');
    expect(text('bowl-price')).toBe('–');
    expect(shown.texts()).toContain(copy.en.scaleRezero);
    expect(disabled('bowl-add')).toBe(true);
  });

  it('a reading over the 20,000 g a bowl can weigh asks for the bowl again, and prices nothing', async () => {
    const shown = await onOrderPage();
    const before = text('subtotal');
    shown.station.devices.scale.place(25_000);
    await shown.settle();
    expect(disabled('bowl-add')).toBe(true);
    expect(shown.texts()).toContain(copy.en.needReading);
    expect(text('subtotal')).toBe(before);
  });

  it('20,000 g is still a bowl: Review opens the bill on it', async () => {
    const shown = await onOrderPage();
    shown.station.devices.scale.place(20_000);
    await shown.settle();
    expect(disabled('bowl-add')).toBe(false);
    await reviewOrder(shown);
    expect(shown.has('bill-sheet')).toBe(true);
  });
});

/** + stops at the most a draft holds of one item, instead of sending a count the station refuses (#132 review, L3). */
describe('bill-and-receipt kiosk, the most of one item', () => {
  it('+ turns off at 20 of one add-on, and no count over 20 is ever sent', async () => {
    const shown = await onOrderPage();
    await shown.press('rail-snacks');
    const [tile] = shown.testIDs('count-');
    if (tile === undefined) throw new Error('the sample menu has no add-on');
    const add = () => document.querySelector<HTMLElement>(`[data-testid="${tile}"] [aria-label^="${copy.en.inc.split('{')[0] ?? ''}"]`);
    const execute = vi.spyOn(shown.station.executor, 'execute');
    for (let tap = 0; tap < 21; tap += 1) {
      const plus = add();
      if (plus === null) throw new Error('no + on the tile');
      await act(() => {
        plus.click();
        return Promise.resolve();
      });
      await shown.settle();
    }
    expect(add()?.getAttribute('aria-disabled')).toBe('true');
    const counts = execute.mock.calls.flatMap(([kind, body]) => (kind === 'set item count' ? [(body as { count: number }).count] : []));
    expect(Math.max(...counts)).toBe(20);
    expect(counts).toHaveLength(20);
  });
});

/** Once the bowl is locked, the page's total is the bill's, whatever the scale reads after (#132 review, L4). */
describe('bill-and-receipt kiosk, the bowl locked', () => {
  it('the footer subtotal stays the bill subtotal when the bowl moves on the scale', async () => {
    const shown = await onOrderPage();
    shown.station.devices.scale.place(486);
    await shown.settle();
    await reviewOrder(shown);
    const bill = text('bill-subtotal');
    expect(bill).not.toBe('');
    expect(text('subtotal')).toBe(bill);
    shown.station.devices.scale.place(900);
    await shown.settle();
    expect(text('subtotal')).toBe(bill);
  });
});

describe('bill-and-receipt kiosk, every tariff stated per 50 g as RM3.50/50g, words only: 486 g of a RM7.00 per 100 g soup is RM34.02', () => {
  const storedPer100 = { event: feature.events['tariff unit set'], payload: { grams: 100, was: 50 }, atStationOutlet: true };
  const plain = (words: string) => words.replaceAll('\u00a0', ' ');

  /** What the diner reads for a 486 g bowl: beside the bowl, then on the bill. */
  async function a486gBowl(synced: Parameters<typeof renderKiosk>[2], language: 'en' | 'zh' | 'ms' = 'en') {
    kiosk = await renderKiosk(undefined, {}, synced);
    const shown = kiosk;
    await shown.press(`language-${language}`);
    await shown.press('start');
    await shown.press('dining-dine-in');
    // A tap on a soup opens the bowl's sheet, which holds the spice levels and the live bowl.
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    const menu = shown.texts().map(plain);
    await shown.press(base);
    const [spice] = shown.testIDs('spice-');
    if (spice === undefined) throw new Error('the sample menu has no spice');
    await shown.press(spice);
    shown.station.devices.scale.place(486);
    await shown.settle();
    const bar = { texts: shown.texts().map(plain), price: plain(text('bowl-price')) };
    await reviewOrder(shown);
    const read = { menu, bar, footer: plain(text('subtotal')), bill: { texts: shown.texts().map(plain), subtotal: plain(text('bill-subtotal')) } };
    await shown.unmount();
    kiosk = undefined;
    return read;
  }

  it('states RM3.50/50g on the menu, beside the bowl and on the bill, at RM34.02', async () => {
    const read = await a486gBowl([]);
    expect(read.menu.some((line) => line.includes('RM3.50/50g'))).toBe(true);
    expect(read.bar.texts).toContain('RM3.50/50g');
    expect(read.bill.texts).toContain('486 g at RM3.50/50g, Mild');
    expect([...read.menu, ...read.bar.texts, ...read.bill.texts].join(' ')).not.toContain('100 g');
    expect(read.bar.price).toBe('RM34.02');
    expect(read.footer).toBe('RM34.02');
    expect(read.bill.subtotal).toBe('RM34.02');
  });

  it('an outlet whose store still holds a tariff unit set to 100 g states it per 50 g all the same, at the same RM34.02', async () => {
    const read = await a486gBowl([storedPer100]);
    expect(read.bar.texts).toContain('RM3.50/50g');
    expect(read.bill.texts).toContain('486 g at RM3.50/50g, Mild');
    expect(read.bar.texts.join(' ')).not.toContain('100 g');
    expect(read.bar.price).toBe('RM34.02');
    expect(read.bill.subtotal).toBe('RM34.02');
  });

  it('a kiosk with no sample data states the synced menu per 50 g too', async () => {
    const soup = onSale('0192a1b2-0000-7000-8000-0000000017f2', 'House mala', 1, { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true });
    const mild = onSale('0192a1b2-0000-7000-8000-0000000017f3', 'Mild', 1, { section: 'spice', chillies: 1 });
    kiosk = await renderKiosk(undefined, { sample: false }, [...soup, ...mild]);
    const shown = kiosk;
    await shown.press('start');
    await shown.press('dining-dine-in');
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the synced menu has no base');
    await shown.press(base);
    const [spice] = shown.testIDs('spice-');
    if (spice === undefined) throw new Error('the synced menu has no spice');
    await shown.press(spice);
    shown.station.devices.scale.place(486);
    await shown.settle();
    expect(shown.texts().map(plain)).toContain('RM3.50/50g');
    expect(shown.texts().map(plain).join(' ')).not.toContain('100 g');
    await shown.press('bowl-add');
    await shown.press('review');
    expect(shown.texts().map(plain)).toContain('486 g at RM3.50/50g, Mild');
  });

  it('states the tariff per 50 g in 中文 and in Malay too, beside the bowl and on the bill, at the same RM34.02', async () => {
    const zh = await a486gBowl([], 'zh');
    expect(zh.bar.texts).toContain('RM3.50/50g');
    expect(zh.bill.texts.some((line) => line.startsWith('486 g，RM3.50/50g'))).toBe(true);
    const ms = await a486gBowl([], 'ms');
    expect(ms.bar.texts).toContain('RM3.50/50g');
    expect(ms.bill.texts.some((line) => line.startsWith('486 g pada kadar RM3.50/50g'))).toBe(true);
    for (const read of [zh, ms]) {
      expect(read.bar.texts.join(' ')).not.toContain('100');
      expect(read.bill.texts.join(' ')).not.toContain('100');
      expect(read.bill.subtotal).toBe('RM34.02');
    }
  });

  it('a base at RM3.85 per 100 g reads RM1.93/50g, rounded half up for the words only; the other soups keep RM3.50/50g and nothing goes back to per 100 g', async () => {
    const oddBase = onSale('0192a1b2-0000-7000-8000-0000000017f1', 'House mala', 5, { section: 'base', senPer100g: 385, fixedAmount: 0, spice: true });
    const logged = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const read = await a486gBowl([...oddBase]);
    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
    expect(read.menu.some((line) => line.includes('RM1.93/50g'))).toBe(true);
    expect(read.bar.texts).toContain('RM3.50/50g');
    expect(read.bill.texts).toContain('486 g at RM3.50/50g, Mild');
    expect([...read.menu, ...read.bar.texts, ...read.bill.texts].join(' ')).not.toContain('100 g');
    expect(read.bar.price).toBe('RM34.02');
  });
});

/** The sample menu's bowl is RM 3.50 per 50 g (Joel 2026-11-08): RM 7.00 per 100 g, the rate the money engine prices by. */
describe('bill-and-receipt kiosk, the sample bowl price', () => {
  it('shows the sample outlet\'s RM3.50/50g, and 460 g is the money engine\'s RM32.20 on the bar and the bill', async () => {
    const shown = await onOrderPage();
    shown.station.devices.scale.place(460);
    await shown.settle();
    const price = formatMoney('MY', bowlAmount(460, 700));
    expect(price).toBe('RM32.20');
    expect(shown.texts()).toContain(copy.en.rate.replace('{rate}', formatMoney('MY', 350)).replace('{per}', '50'));
    expect(shown.texts()).toContain(price);
    await reviewOrder(shown);
    expect(text('bill-subtotal')).toBe(price);
  });
});

/** The bowl's sheet takes nothing onto the order until Add to order: Cancel and Close leave the order as it was. */
describe("bill-and-receipt kiosk, the bowl's sheet", () => {
  async function onSheet(): Promise<{ readonly shown: RenderedKiosk; readonly base: string; readonly spice: string }> {
    kiosk = await renderKiosk();
    const shown = kiosk;
    await shown.press('start');
    await shown.press('dining-dine-in');
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    await shown.press(base);
    const [spice] = shown.testIDs('spice-');
    if (spice === undefined) throw new Error('the sample menu has no spice');
    await shown.press(spice);
    return { shown, base, spice };
  }
  /** The order's draft row, as the kiosk holds it: its soup and its spice level. */
  const draftOf = async (shown: RenderedKiosk) => [...(await shown.station.executor.rows(drafts)).values()][0] as { readonly base: unknown; readonly spice: unknown } | undefined;

  it.each(['bowl-cancel', 'bowl-close'])('%s after picking a soup and a spice level leaves the order with neither', async (button) => {
    const { shown } = await onSheet();
    await shown.press(button);
    expect(shown.has('bowl-sheet')).toBe(false);
    expect(await draftOf(shown)).toMatchObject({ base: null, spice: null });
  });

  it('Cancel after changing the spice level of a soup already added keeps the level it had', async () => {
    const { shown, base, spice } = await onSheet();
    await shown.press('bowl-add');
    const before = await draftOf(shown);
    await shown.press(base);
    const other = shown.testIDs('spice-').find((each) => each !== spice);
    if (other === undefined) throw new Error('the sample menu has one spice level only');
    await shown.press(other);
    await shown.press('bowl-cancel');
    expect((await draftOf(shown))?.spice).toEqual(before?.spice);
  });

  it('behind the open sheet the footer never asks for the soup or spice level picked there: a weighed bowl with its spice level waits only to be added', async () => {
    const { shown } = await onSheet();
    shown.station.devices.scale.place(486);
    await shown.settle();
    expect(shown.texts()).not.toContain(copy.en.needSoup);
    expect(shown.texts()).not.toContain(copy.en.needSpice);
    expect(text('why-not')).toBe(copy.en.addBowlFirst);
    await shown.press('bowl-cancel');
    expect(shown.texts()).not.toContain(copy.en.needSoup);
    expect(text('why-not')).toBe(copy.en.addBowlFirst);
  });

  it('Add to order puts the weighed bowl, with its soup and spice level, on the order', async () => {
    const { shown } = await onSheet();
    shown.station.devices.scale.place(486);
    await shown.settle();
    await shown.press('bowl-add');
    const draft = (await draftOf(shown)) as { readonly bowls?: readonly { readonly base: unknown; readonly spice: unknown }[] } | undefined;
    expect(draft?.bowls).toHaveLength(1);
    expect(draft?.bowls?.[0]?.base).not.toBeNull();
    expect(draft?.bowls?.[0]?.spice).not.toBeNull();
  });
});

/** The Soup header states a rate only when every soup on the menu has the same one. */
describe('bill-and-receipt kiosk, the Soup header', () => {
  const header = () => (document.querySelector('[data-testid="section-soup"]')?.textContent ?? '').replaceAll(' ', ' ');
  async function onMenu(synced: Parameters<typeof renderKiosk>[2] = []): Promise<void> {
    kiosk = await renderKiosk(undefined, {}, synced);
    await kiosk.press('start');
    await kiosk.press('dining-dine-in');
  }

  it('states the one rate when every soup has it', async () => {
    await onMenu();
    expect(header()).toMatch(/^Soup · RM3\.50\/50g/);
  });

  it('states no rate when one soup has a rate of its own', async () => {
    const dearer = onSale('0192a1b2-0000-7000-8000-0000000017f2', 'House soup', 6, { section: 'base', senPer100g: 900, fixedAmount: 0, spice: true });
    await onMenu(dearer);
    expect(header()).toMatch(/^SoupPick one/);
  });
});

describe('bill-and-receipt kiosk, spice only on a soup that offers one (the sample menu: the two Mala soups)', () => {
  const plain = (words: string) => words.replaceAll(' ', ' ');

  async function onSheetOf(soup: number): Promise<RenderedKiosk> {
    kiosk = await renderKiosk();
    const shown = kiosk;
    await shown.press('start');
    await shown.press('dining-dine-in');
    const base = shown.testIDs('base-')[soup];
    if (base === undefined) throw new Error(`the sample menu has no soup ${String(soup)}`);
    await shown.press(base);
    return shown;
  }

  it('Kampong Mala Soup asks for Mild, Medium or Hot, and is not added until one is picked', async () => {
    const shown = await onSheetOf(0);
    expect(shown.has('section-spice')).toBe(true);
    expect(shown.testIDs('spice-').map((testID) => text(testID))).toEqual(['Mild', 'Medium', 'Hot']);
    shown.station.devices.scale.place(486);
    await shown.settle();
    await shown.press('bowl-add');
    expect(shown.has('bowl-sheet')).toBe(true);
    const [, medium] = shown.testIDs('spice-');
    if (medium === undefined) throw new Error('the sample menu has no second spice level');
    await shown.press(medium);
    await shown.press('bowl-add');
    if (shown.has('drink-offer')) await shown.press('offer-no');
    await shown.press('review');
    expect(shown.texts().map(plain)).toContain('486 g at RM3.50/50g, Medium');
  });

  it('Kampong Collagen Soup shows no spice level to pick, and reaches the bill with none at the same RM34.02', async () => {
    const shown = await onSheetOf(1);
    expect(shown.has('bowl-sheet')).toBe(true);
    expect(shown.has('section-spice')).toBe(false);
    expect(shown.testIDs('spice-')).toEqual([]);
    shown.station.devices.scale.place(486);
    await shown.settle();
    await shown.press('bowl-add');
    await reviewOrder(shown);
    expect(shown.texts().map(plain)).toContain('486 g at RM3.50/50g');
    expect(plain(text('bill-subtotal'))).toBe('RM34.02');
  });

  it('a level picked for a Mala soup does not follow the diner to a soup that offers none', async () => {
    const shown = await onSheetOf(0);
    const [mild] = shown.testIDs('spice-');
    if (mild === undefined) throw new Error('the sample menu has no spice level');
    await shown.press(mild);
    await shown.press('bowl-add');
    if (shown.has('drink-offer')) await shown.press('offer-no');
    const collagen = shown.testIDs('base-')[1];
    if (collagen === undefined) throw new Error('the sample menu has no second soup');
    await shown.press(collagen);
    await shown.press('bowl-add');
    shown.station.devices.scale.place(486);
    await shown.settle();
    await reviewOrder(shown);
    expect(shown.texts().map(plain)).toContain('486 g at RM3.50/50g');
  });
});

/**
 * Several bowls on one order (Joel 2026-11-08, S1-S7 answered 2026-11-13):
 * each bowl is weighed as it is added, the next waits for the scale to read
 * 0 g, the bill holds a line per bowl with Remove, and the buzzer and clip
 * page asks for a clip per bowl. Sample: RM 3.50 per 50 g, so 486 g is
 * RM 34.02 and 380 g is RM 26.60, RM 60.62 together.
 */
describe('bill-and-receipt kiosk, several bowls on one order', () => {
  const plain = (words: string) => words.replaceAll(' ', ' ');

  /** Open a soup's sheet, pick its first spice level if it asks for one, put `grams` on the scale and add the bowl. */
  async function addBowl(shown: RenderedKiosk, soup: number, grams: number): Promise<void> {
    const base = shown.testIDs('base-')[soup];
    if (base === undefined) throw new Error(`the sample menu has no soup ${String(soup)}`);
    await shown.press(base);
    const [spice] = shown.testIDs('spice-');
    if (spice !== undefined) await shown.press(spice);
    shown.station.devices.scale.place(grams);
    await shown.settle();
    await shown.press('bowl-add');
    if (shown.has('drink-offer')) await shown.press('offer-no');
  }

  async function onMenu(): Promise<RenderedKiosk> {
    kiosk = await renderKiosk();
    const shown = kiosk;
    await shown.press('start');
    await shown.press('dining-dine-in');
    return shown;
  }

  it('two bowls, each weighed as it is added, make one bill: RM34.02 + RM26.60 = RM60.62', async () => {
    const shown = await onMenu();
    await addBowl(shown, 0, 486);
    expect(plain(text('subtotal'))).toBe('RM34.02');
    expect(shown.texts()).toContain(fill(copy.en.bowlAdded, { n: 1 }));
    shown.station.devices.scale.place(0);
    await shown.settle();
    await addBowl(shown, 1, 380);
    expect(plain(text('subtotal'))).toBe('RM60.62');
    expect(shown.texts()).toContain(fill(copy.en.subtotalMany, { n: 2 }));
    await shown.press('review');
    const bill = shown.texts().map(plain);
    expect(bill).toContain('Bowl 1 · Kampong Mala Soup');
    expect(bill).toContain('486 g at RM3.50/50g, Mild');
    expect(bill).toContain('Bowl 2 · Kampong Collagen Soup');
    expect(bill).toContain('380 g at RM3.50/50g');
    expect(plain(text('bill-subtotal'))).toBe('RM60.62');
  });

  it('the next bowl waits for the last one to come off the scale: Add to order stays off until the scale reads 0 g', async () => {
    const shown = await onMenu();
    await addBowl(shown, 0, 486);
    const collagen = shown.testIDs('base-')[1];
    if (collagen === undefined) throw new Error('the sample menu has no second soup');
    await shown.press(collagen);
    expect(disabled('bowl-add')).toBe(true);
    expect(shown.texts()).toContain(copy.en.liftFirst);
    shown.station.devices.scale.place(0);
    await shown.settle();
    shown.station.devices.scale.place(380);
    await shown.settle();
    expect(disabled('bowl-add')).toBe(false);
    expect(shown.texts()).not.toContain(copy.en.liftFirst);
  });

  it('the bowl still on the scale is named by its number on the order: bowl 1 removed, bowl 2 becomes bowl 1', async () => {
    const shown = await onMenu();
    await addBowl(shown, 0, 486);
    shown.station.devices.scale.place(0);
    await shown.settle();
    await addBowl(shown, 1, 380);
    expect(shown.texts()).toContain(fill(copy.en.bowlAdded, { n: 2 }));
    await shown.press('review');
    await shown.press('remove-bowl-1');
    await shown.press('change');
    expect(shown.texts()).toContain(fill(copy.en.bowlAdded, { n: 1 }));
    expect(shown.texts()).not.toContain(fill(copy.en.bowlAdded, { n: 2 }));
  });

  it('a bowl taken off the order while still on the scale is no longer said to be in it', async () => {
    const shown = await onMenu();
    await addBowl(shown, 0, 486);
    shown.station.devices.scale.place(0);
    await shown.settle();
    await addBowl(shown, 1, 380);
    await shown.press('review');
    await shown.press('remove-bowl-2');
    await shown.press('change');
    expect(shown.texts()).not.toContain(fill(copy.en.bowlAdded, { n: 1 }));
    expect(shown.texts()).not.toContain(fill(copy.en.bowlAdded, { n: 2 }));
  });

  it('the first bowl is never held back: removed and weighed again without lifting it, it goes straight back on the order', async () => {
    const shown = await onMenu();
    await addBowl(shown, 0, 486);
    await shown.press('review');
    await shown.press('remove-bowl-1');
    shown.station.devices.scale.place(520);
    await shown.settle();
    const mala = shown.testIDs('base-')[0];
    if (mala === undefined) throw new Error('the sample menu has no soup');
    await shown.press(mala);
    const [spice] = shown.testIDs('spice-');
    if (spice !== undefined) await shown.press(spice);
    expect(disabled('bowl-add')).toBe(false);
    expect(shown.texts()).not.toContain(copy.en.liftFirst);
    expect(shown.texts()).not.toContain(fill(copy.en.bowlAdded, { n: 1 }));
    await shown.press('bowl-add');
    if (shown.has('drink-offer')) await shown.press('offer-no');
    await shown.press('review');
    expect(shown.texts().map(plain)).toContain('520 g at RM3.50/50g, Mild');
  });

  it('Review is off until a bowl is in the order, and says why', async () => {
    const shown = await onMenu();
    expect(disabled('review')).toBe(true);
    expect(text('why-not')).toBe(copy.en.addBowlFirst);
    await addBowl(shown, 1, 380);
    expect(disabled('review')).toBe(false);
  });

  it('Remove takes a bowl off the bill and the subtotal follows; the bill stays open on the bowls left', async () => {
    const shown = await onMenu();
    await addBowl(shown, 0, 486);
    shown.station.devices.scale.place(0);
    await shown.settle();
    await addBowl(shown, 1, 380);
    await shown.press('review');
    await shown.press('remove-bowl-2');
    expect(shown.has('bill-sheet')).toBe(true);
    expect(shown.has('remove-bowl-2')).toBe(false);
    expect(plain(text('bill-subtotal'))).toBe('RM34.02');
    await shown.press('remove-bowl-1');
    expect(shown.has('bill-sheet')).toBe(false);
    expect(disabled('review')).toBe(true);
  });

  it('the buzzer and clip page asks for a clip per bowl, named by its soup, and goes on only when every bowl has one', async () => {
    const shown = await onMenu();
    await addBowl(shown, 0, 486);
    shown.station.devices.scale.place(0);
    await shown.settle();
    await addBowl(shown, 1, 380);
    await shown.press('review');
    await shown.press('continue');
    expect(shown.texts()).toContain(fill(copy.en.clipFor, { n: 1, name: 'Kampong Mala Soup' }));
    expect(shown.texts()).toContain(fill(copy.en.clipFor, { n: 2, name: 'Kampong Collagen Soup' }));
    shown.station.devices.scanner.scan('KM-BZ-DMBZ00000007');
    await shown.settle();
    shown.station.devices.scanner.scan('KM-CL-DMCC00000012');
    await shown.settle();
    expect(text('clip-1-number')).toBe('12');
    expect(shown.has('pay')).toBe(false);
    // The same clip again is refused: bowl 2 stays without one, and the diner is told which bowl has it and to take another.
    shown.station.devices.scanner.scan('KM-CL-DMCC00000012');
    await shown.settle();
    expect(shown.has('clip-2-number')).toBe(false);
    expect(shown.texts()).toContain(fill(copy.en.clipTaken, { n: 12, b: 1 }));
    expect(shown.has('pay')).toBe(false);
    shown.station.devices.scanner.scan('KM-CL-DMCC00000013');
    await shown.settle();
    expect(text('clip-2-number')).toBe('13');
    expect(shown.has('pay')).toBe(true);
  });

  it('an order holds six bowls: the seventh is not added and the sheet says so', async () => {
    const shown = await onMenu();
    for (let bowl = 0; bowl < 6; bowl += 1) {
      await addBowl(shown, 1, 300);
      shown.station.devices.scale.place(0);
      await shown.settle();
    }
    expect(plain(text('subtotal'))).toBe('RM126.00');
    const collagen = shown.testIDs('base-')[1];
    if (collagen === undefined) throw new Error('the sample menu has no second soup');
    await shown.press(collagen);
    shown.station.devices.scale.place(300);
    await shown.settle();
    expect(disabled('bowl-add')).toBe(true);
    expect(shown.texts()).toContain(fill(copy.en.mostBowls, { n: 6 }));
  });
});
