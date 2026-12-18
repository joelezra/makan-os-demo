// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stationStream } from '@makan/contracts';
import { renderKitchen, type RenderedKitchen } from '@makan/station/testing';
import { ItemLocalNamesSet } from '../../../menu-item-list/domain/index.ts';
import { KitchenSettingsSet, kdsTicket } from '../../domain/index.ts';
import { DEFAULT_KITCHEN_SETTINGS } from '../../domain/values.ts';
import { DEMO_ORDERS, SAMPLE_ITEMS, SAMPLE_ITEM_NAMES as names, kitchenOrderOf, type DemoOrder } from '../demo-orders.ts';
import { copy } from '../copy.ts';

const en = copy.en;
let kitchen: RenderedKitchen | undefined;
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1 });
});
afterEach(async () => {
  await kitchen?.unmount();
  kitchen = undefined;
  vi.useRealTimers();
});

const order = (index: number): DemoOrder => {
  const found = DEMO_ORDERS[index];
  if (found === undefined) throw new Error(`no demo order ${String(index)}`);
  return found;
};
const TWO_SOUPS_AND_A_TEA = order(0);
const TAKEAWAY_STIR_FRY = order(1);
const SOUP_CHIPS_AND_A_TEA = order(5);

/** A diner pays at kiosk u1: the kiosk sends the kitchen order over the emulated LAN, and the KDS takes it. */
async function pay(shown: RenderedKitchen, demo: DemoOrder, buzzer: number, minutesAgo = 0, firstClip = buzzer) {
  const answer = await shown.lan.run('u1', 'send order to kitchen', kitchenOrderOf(demo, buzzer, firstClip, buzzer, new Date(Date.now() - minutesAgo * 60_000)));
  expect(answer.outcome).toBe('accepted');
  await shown.settle();
  await pastReread(shown);
}

/** Runs the board's clock past its next re-read, a 1 s tick (useRereadEvery in board.tsx), and settles what it then shows. */
async function pastReread(shown: RenderedKitchen) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1100);
  });
  await shown.settle();
}

/** A quiet kitchen: the clock runs to `at` with no tap and no new order, and the board shows it at its next 1 s re-read. */
async function quietUntil(shown: RenderedKitchen, at: number) {
  const jump = at - 1100 - Date.now();
  expect(jump).toBeGreaterThan(0);
  vi.setSystemTime(Date.now() + jump);
  await pastReread(shown);
}
const MINUTE = 60_000;
/** A timer's `m:ss` (after any SLOW or LATE) in seconds. */
const secondsOn = (timer: string) => {
  const [, m, s] = /(\d+):(\d\d)$/.exec(timer) ?? [];
  return Number(m) * 60 + Number(s);
};

/** The payloads of the events of `kind` the KDS stored in its own stream. */
async function stored(shown: RenderedKitchen, kind: string): Promise<Record<string, unknown>[]> {
  const events = await shown.station.store.read(stationStream(shown.station.binding.stationId, shown.station.binding.series), 0, 10_000);
  return events.filter((event) => event.kind === kind).map((event) => event.payload as Record<string, unknown>);
}
interface TicketRow {
  readonly callNumber: number;
  readonly state: string;
  readonly done: readonly { readonly unit: { readonly part: string; readonly position: number }; readonly notComing: { readonly reason: string; readonly note: string | null } | null }[];
}
/** The ticket of a buzzer as the KDS's kds-ticket row holds it. */
async function ticketRow(shown: RenderedKitchen, buzzer: number): Promise<TicketRow> {
  const rows = [...(await shown.station.executor.rows(kdsTicket)).values()] as TicketRow[];
  const found = rows.filter((row) => row.callNumber === buzzer);
  expect(found).toHaveLength(1);
  return found[0] as TicketRow;
}
const doneUnits = (row: TicketRow) => row.done.map((d) => `${d.unit.part} ${String(d.unit.position)}`).sort();

/** Done takes two taps within a second: the first asks for the second, which records it. */
async function finish(shown: RenderedKitchen, testID: string) {
  await shown.press(testID);
  await shown.press(testID);
}

const text = (testID: string) => (document.querySelector(`[data-testid="${testID}"]`)?.textContent ?? '').replace(/\u2011/g, '-');

describe('kitchen board, whole order (kds-1)', () => {
  it('shows a paid order as a column: buzzer, type, placed time, each bowl with clip, weight, soup and spice, then the drink, no amount', async () => {
    kitchen = await renderKitchen('kds-1');
    await pay(kitchen, TWO_SOUPS_AND_A_TEA, 27);
    expect(kitchen.has('ticket-27')).toBe(true);
    expect(text('ticket-27-buzzer')).toBe('27');
    const column = text('ticket-27');
    expect(column).toContain(en.dineIn);
    expect(column).toContain(names.malaSoup);
    expect(column).toContain(`Spice: ${names.hot}`);
    expect(column).toContain(names.collagenSoup);
    expect(column).toContain(names.thaiMilkTea);
    expect(column).toContain('420 g');
    expect(column).toMatch(/Placed \d\d:\d\d/);
    expect(column).not.toMatch(/RM|\d+\.\d\d/);
    // Spice only where the soup has one: the collagen soup's line says no spice.
    expect(text('item-27-bowl-2')).not.toContain('Spice');
  });

  it("a KDS set to Chinese shows an item's Chinese name where the menu sets one, else its English name", async () => {
    kitchen = await renderKitchen('kds-1', [
      { event: KitchenSettingsSet, payload: { settings: { ...DEFAULT_KITCHEN_SETTINGS, language: 'zh' }, was: DEFAULT_KITCHEN_SETTINGS }, atStationOutlet: true },
      { event: ItemLocalNamesSet, payload: { itemId: SAMPLE_ITEMS.malaSoup, nameMs: 'Sup Mala Kampong', nameZh: '招牌麻辣' } },
    ]);
    await pay(kitchen, TWO_SOUPS_AND_A_TEA, 27);
    expect(text('item-27-bowl-1')).toContain('招牌麻辣');
    expect(text('item-27-bowl-1')).not.toContain(names.malaSoup);
    expect(text('item-27-bowl-1')).not.toContain('Sup Mala Kampong');
    expect(text('item-27-bowl-2')).toContain(names.collagenSoup);
  });

  it('draws the buzzer bigger than any other text on the ticket', async () => {
    kitchen = await renderKitchen('kds-1');
    await pay(kitchen, TWO_SOUPS_AND_A_TEA, 27);
    const sizeOf = (element: Element) => Number.parseFloat(getComputedStyle(element).fontSize);
    const buzzer = sizeOf(document.querySelector('[data-testid="ticket-27-buzzer"]') as Element);
    const others = Array.from(document.querySelectorAll('[data-testid="ticket-27"] *')).filter((element) => element.getAttribute('data-testid') !== 'ticket-27-buzzer' && Array.from(element.childNodes).some((child) => child.nodeType === child.TEXT_NODE));
    expect(others.length).toBeGreaterThan(5);
    for (const element of others) expect(sizeOf(element)).toBeLessThan(buzzer);
  });

  it('says SLOW at the warn minutes and LATE at the overdue minutes, in words beside the timer', async () => {
    kitchen = await renderKitchen('kds-1');
    await pay(kitchen, TAKEAWAY_STIR_FRY, 31, 7);
    await pay(kitchen, TAKEAWAY_STIR_FRY, 32, 11, 40);
    await pay(kitchen, TAKEAWAY_STIR_FRY, 33, 0, 50);
    expect(text('ticket-31-timer')).toMatch(/^SLOW 7:\d\d$/);
    expect(text('ticket-32-timer')).toMatch(/^LATE 11:\d\d$/);
    expect(text('ticket-33-timer')).toMatch(/^0:\d\d$/);
  });

  it('Done marks that item done, Mark all done readies the ticket, and the number goes to the Ready strip', async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    await pay(shown, TWO_SOUPS_AND_A_TEA, 27);
    await finish(shown, 'item-27-bowl-1');
    expect(await stored(shown, 'line bumped')).toEqual([expect.objectContaining({ unit: { part: 'bowl', position: 1 }, bumpedOn: 'kds-1', notComing: null })]);
    expect(doneUnits(await ticketRow(shown, 27))).toEqual(['bowl 1']);
    expect(text('item-27-bowl-1')).toContain(en.doneWord);
    await finish(shown, 'ticket-27-all');
    expect(await stored(shown, 'kds ticket ready')).toEqual([expect.objectContaining({ readyOn: 'kds-1', alreadyServed: false })]);
    const ticket = await ticketRow(shown, 27);
    expect(ticket.state).toBe('ready');
    expect(doneUnits(ticket)).toEqual(['bowl 1', 'bowl 2', 'drink 1']);
    expect(shown.has('ticket-27')).toBe(false);
    expect(shown.has('ready-27')).toBe(true);
  });

  it('a tap on a Ready number recalls that ticket: it comes back with every item open', async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    await pay(shown, TAKEAWAY_STIR_FRY, 22);
    await finish(shown, 'ticket-22-all');
    await shown.press('ready-22');
    expect(await stored(shown, 'kds ticket recalled')).toEqual([expect.objectContaining({ reopened: [{ part: 'bowl', position: 1 }] })]);
    const ticket = await ticketRow(shown, 22);
    expect(ticket.state).toBe('open');
    expect(ticket.done).toEqual([]);
    expect(shown.has('ready-22')).toBe(false);
    expect(shown.has('ticket-22')).toBe(true);
    expect(text('item-22-bowl-1')).not.toContain(en.doneWord);
  });

  it('the order-type tabs count open orders and show only that type', async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    await pay(shown, TWO_SOUPS_AND_A_TEA, 27);
    await pay(shown, TAKEAWAY_STIR_FRY, 28, 0, 40);
    expect(text('tab-all')).toContain('2');
    expect(text('tab-takeaway')).toContain('1');
    await shown.press('tab-takeaway');
    expect(shown.has('ticket-28')).toBe(true);
    expect(shown.has('ticket-27')).toBe(false);
    await shown.press('tab-dine-in');
    expect(shown.has('ticket-27')).toBe(true);
    expect(shown.has('ticket-28')).toBe(false);
  });

  it('says "Ready: none" and no wait estimate until there is one; the Ready label shows only with a number to buzz', async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    expect(text('ready-none')).toBe(en.readyNone);
    expect(shown.has('kds-wait')).toBe(false);
    expect(shown.texts()).not.toContain(en.waitNow);
    await pay(shown, TAKEAWAY_STIR_FRY, 22);
    await finish(shown, 'ticket-22-all');
    expect(shown.has('ready-none')).toBe(false);
    expect(shown.texts()).toContain(en.readyBuzz);
  });

  it('one problem strip: all clear says when it checked; the same buzzer on two orders is flagged on both, and both can be served', async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    expect(text('no-problems')).toMatch(/^No problems\. Checked \d\d:\d\d$/);
    await pay(shown, TWO_SOUPS_AND_A_TEA, 31);
    await pay(shown, TAKEAWAY_STIR_FRY, 31, 0, 40);
    expect(shown.texts()).toContain('Buzzer 31 on two orders');
    expect(shown.texts().filter((t) => t === en.sameBuzzer)).toHaveLength(2);
    expect(shown.has('no-problems')).toBe(false);
    for (let n = 0; n < 2; n += 1) await finish(shown, 'ticket-31-all');
    expect(shown.has('no-problems')).toBe(true);
  });

  it('a clip on two orders names both buzzers, on the strip and on each bowl', async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    // Buzzer 31's bowls take clips 40 and 41; buzzer 32's bowl takes clip 41 again.
    await pay(shown, TWO_SOUPS_AND_A_TEA, 31, 0, 40);
    await pay(shown, TAKEAWAY_STIR_FRY, 32, 0, 41);
    expect(shown.texts()).toContain('Clip 41 is on buzzer 31 and buzzer 32');
    expect(shown.texts().some((t) => t.includes('Clip 41 is on two orders'))).toBe(true);
    expect(shown.texts().some((t) => t.includes('on two bowls'))).toBe(false);
  });

  it('a clip on two bowls of one order says so, not two orders', async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    const paid = kitchenOrderOf(TWO_SOUPS_AND_A_TEA, 27, 12, 27);
    const answer = await shown.lan.run('u1', 'send order to kitchen', { ...paid, bowls: paid.bowls.map((bowl) => ({ ...bowl, clip: 12 })) });
    expect(answer.outcome).toBe('accepted');
    await shown.settle();
    await pastReread(shown);
    expect(shown.texts()).toContain('Clip 12 is on two bowls of buzzer 27');
    expect(shown.texts().filter((t) => t.includes('Clip 12 is on two bowls') && t !== 'Clip 12 is on two bowls of buzzer 27')).toHaveLength(2);
    expect(shown.texts().some((t) => t.includes('two orders'))).toBe(false);
  });
});

describe('kitchen board, the pass and Can\'t make it', () => {
  it('kds-1 is the pass while kds-2 cooks soup: once the team has done its bowls, the pass says Serve and serves the order', async () => {
    kitchen = await renderKitchen('kds-1', [], ['kds-2']);
    const shown = kitchen;
    await pay(shown, TWO_SOUPS_AND_A_TEA, 27);
    expect(text('ticket-27-all')).toBe(en.markAll);
    await finish(shown, 'item-27-drink-1');
    const [ticket] = [...(await shown.station.executor.rows(kdsTicket)).values()] as { ticketId: string }[];
    for (const position of [1, 2]) {
      const answer = await shown.lan.run('kds-2', 'bump line', { ticketId: ticket?.ticketId, part: 'bowl', position });
      expect(answer.outcome).toBe('accepted');
    }
    await shown.lan.settle();
    await pastReread(shown);
    expect(text('item-27-bowl-2')).toContain(en.doneWord);
    expect(text('ticket-27-all')).toBe(en.serve);
    expect(await stored(shown, 'kds ticket ready')).toEqual([]);
    await finish(shown, 'ticket-27-all');
    expect(await stored(shown, 'kds ticket ready')).toEqual([expect.objectContaining({ readyOn: 'kds-1' })]);
    expect((await ticketRow(shown, 27)).state).toBe('ready');
    expect(shown.has('ready-27')).toBe(true);
  });

  it("Can't make it: the cook picks the item and the reason, the item says Not coming, and the order is served without it", async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    await pay(shown, TWO_SOUPS_AND_A_TEA, 27);
    await shown.press('ticket-27-cant');
    expect(shown.has('cant-make')).toBe(true);
    await shown.press('cant-item-bowl-2');
    await shown.press('cant-reason-out-of-stock');
    expect(await stored(shown, 'line bumped')).toEqual([expect.objectContaining({ unit: { part: 'bowl', position: 2 }, notComing: { reason: 'out of stock', note: null } })]);
    expect(await stored(shown, 'kds item not coming')).toEqual([expect.objectContaining({ unit: { part: 'bowl', position: 2 }, why: { reason: 'out of stock', note: null } })]);
    expect((await ticketRow(shown, 27)).done).toEqual([expect.objectContaining({ unit: { part: 'bowl', position: 2 }, notComing: { reason: 'out of stock', note: null } })]);
    expect(shown.has('cant-make')).toBe(false);
    expect(text('item-27-bowl-2')).toContain(en.notComing);
    expect(text('item-27-bowl-2')).toContain(en.outOfStock);
    // The pass's own last bump serves: the order goes to Ready without the bowl it can't make.
    await finish(shown, 'item-27-bowl-1');
    await finish(shown, 'item-27-drink-1');
    expect(shown.has('ticket-27')).toBe(false);
    expect(shown.has('ready-27')).toBe(true);
  });
});

describe("kitchen board, Can't make it's Other and Undo", () => {
  it('Other goes with no note (the manager adds one), and a tap on the item takes the mark back', async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    await pay(shown, TWO_SOUPS_AND_A_TEA, 22);
    await shown.press('ticket-22-cant');
    await shown.press('cant-item-bowl-2');
    await shown.press('cant-reason-other');
    expect(await stored(shown, 'line bumped')).toEqual([expect.objectContaining({ unit: { part: 'bowl', position: 2 }, notComing: { reason: 'other', note: null } })]);
    expect(text('item-22-bowl-2')).toContain(en.otherCheck);
    expect(text('item-22-bowl-2')).toContain(en.tapUndo);
    await shown.press('item-22-bowl-2');
    expect(await stored(shown, 'bump taken back')).toEqual([expect.objectContaining({ unit: { part: 'bowl', position: 2 }, wasNotComing: true })]);
    expect((await ticketRow(shown, 22)).done).toEqual([]);
    expect(text('item-22-bowl-2')).not.toContain(en.notComing);
    expect(shown.has('ticket-22-cant')).toBe(true);
  });
});

describe('kitchen board, large text', () => {
  it("the cook's Large text switch draws the words bigger and shows four orders across, the fifth waiting behind", async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    for (const [index, buzzer] of [[0, 21], [1, 22], [2, 23], [3, 24], [4, 25]] as const) await pay(shown, order(index), buzzer, 0, buzzer * 4);
    expect(shown.testIDs('ticket-').filter((id) => /^ticket-\d+$/.test(id))).toHaveLength(5);
    expect((document.querySelector('[data-testid="ticket-21"]') as HTMLElement).style.width).toBe('20%');
    const sizeOf = () => Number.parseFloat(getComputedStyle(document.querySelector('[data-testid="ticket-21-buzzer"]') as Element).fontSize);
    const standard = sizeOf();
    expect(text('kds-text-size')).toBe(en.largeText);
    await shown.press('kds-text-size');
    expect(text('kds-text-size')).toBe(en.standardText);
    expect(sizeOf()).toBeGreaterThan(standard);
    expect(shown.testIDs('ticket-').filter((id) => /^ticket-\d+$/.test(id))).toHaveLength(4);
    expect(text('more')).toBe(en.moreOne);
    // The four columns share the whole board: a quarter each, no empty fifth slot.
    const widthOf = (id: string) => (document.querySelector(`[data-testid="${id}"]`) as HTMLElement).style.width;
    expect(widthOf('ticket-21')).toBe('25%');
  }, 20_000);
});

describe('kitchen board, a team screen (kds-2 boots into Soup)', () => {
  it('shows only its team\'s items in queue order with Cook now, time against the estimate, Done, and the all-day count', async () => {
    kitchen = await renderKitchen('kds-2');
    const shown = kitchen;
    await pay(shown, TWO_SOUPS_AND_A_TEA, 27);
    await pay(shown, TAKEAWAY_STIR_FRY, 28, 0, 40);
    expect(text('kds-title')).toBe('Kitchen · Soup');
    expect(shown.testIDs('card-').filter((id) => !id.endsWith('-done') && !id.endsWith('-cant'))).toEqual(['card-27-bowl-1', 'card-27-bowl-2']);
    expect(text('card-27-bowl-1')).toContain(en.cookNow);
    expect(text('card-27-bowl-1')).toMatch(/0:\d\d of 4:00/);
    expect(text('all-day')).toContain(names.malaSoup);
    expect(text('all-day')).not.toContain(names.malaStirFry);
    await finish(shown, 'card-27-bowl-1-done');
    expect(await stored(shown, 'line bumped')).toEqual([expect.objectContaining({ unit: { part: 'bowl', position: 1 }, department: 'soup', bumpedOn: 'kds-2' })]);
    expect(doneUnits(await ticketRow(shown, 27))).toEqual(['bowl 1']);
    expect(shown.has('card-27-bowl-1')).toBe(false);
  });

  it('the cook can switch the screen to the whole order or another team', async () => {
    kitchen = await renderKitchen('kds-2');
    const shown = kitchen;
    await pay(shown, TAKEAWAY_STIR_FRY, 28);
    expect(shown.testIDs('card-')).toEqual([]);
    await shown.press('view-stir-fry');
    expect(text('kds-title')).toBe('Kitchen · Stir-fry');
    expect(shown.has('card-28-bowl-1')).toBe(true);
    await shown.press('view-all');
    expect(text('kds-title')).toBe('Kitchen · Whole order');
    expect(shown.has('ticket-28')).toBe(true);
  });
});

describe('kitchen board, snacks (K36)', () => {
  it('a snack is its own item, never on the bowl; the Snacks screen shows it with the buzzer and the clip; the order is ready only once it is done', async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    // Clip 41, never the buzzer's number, so the card's clip is told apart from its buzzer.
    await pay(shown, SOUP_CHIPS_AND_A_TEA, 29, 0, 41);
    expect(text('item-29-bowl-1')).not.toContain(names.potatoChips);
    expect(text('item-29-snack-1')).toContain(names.potatoChips);
    expect(text('item-29-snack-1')).toContain('x2');
    await shown.press('view-snacks');
    expect(text('kds-title')).toBe('Kitchen · Snacks');
    expect(shown.testIDs('card-').filter((id) => !id.endsWith('-done') && !id.endsWith('-cant'))).toEqual(['card-29-snack-1']);
    expect(text('card-29-snack-1')).toContain('29');
    expect(text('card-29-snack-1')).toContain('Clip 41');
    expect(text('card-29-snack-1')).not.toContain('Clip 29');
    expect(text('card-29-snack-1')).toContain('x2');
    expect(text('all-day')).toContain(names.potatoChips);
    expect(text('all-day')).toContain(en.roleSnack);
    await shown.press('view-all');
    await finish(shown, 'item-29-bowl-1');
    await finish(shown, 'item-29-drink-1');
    expect((await ticketRow(shown, 29)).state).toBe('open');
    await finish(shown, 'item-29-snack-1');
    expect((await ticketRow(shown, 29)).state).toBe('ready');
    expect(shown.has('ready-29')).toBe(true);
  });

  it("a snack card's Done takes two taps, like a bowl's", async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    await pay(shown, SOUP_CHIPS_AND_A_TEA, 29, 0, 41);
    await shown.press('view-snacks');
    await shown.press('card-29-snack-1-done');
    expect(text('card-29-snack-1-done')).toBe(en.tapAgain);
    expect(await stored(shown, 'line bumped')).toEqual([]);
    await shown.press('card-29-snack-1-done');
    expect(await stored(shown, 'line bumped')).toEqual([expect.objectContaining({ unit: { part: 'snack', position: 1 } })]);
  });

  it('a bowl with no spice shows nothing under its soup: bowls hold no add-ons now', async () => {
    kitchen = await renderKitchen('kds-1');
    await pay(kitchen, order(4), 30, 0, 42);
    expect(text('item-30-bowl-3')).toContain(names.collagenSoup);
    expect(text('item-30-bowl-3')).not.toContain('No add-ons');
  });
});

describe('kitchen board, Done takes two taps', () => {
  /** Runs the board's clock to `ms` after `from` (fake timers that also run on their own, so the harness's own waits settle; its settling takes clock time too, so the jump is what is left). */
  async function at(from: number, ms: number) {
    const left = from + ms - Date.now();
    expect(left).toBeGreaterThan(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(left);
    });
  }

  it('a first tap on an item asks for a second and records nothing; a second tap 900 ms later records it, 1100 ms later it has reset', async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    await pay(shown, TWO_SOUPS_AND_A_TEA, 27);
    const before = text('item-27-bowl-1');
    let armed = Date.now();
    await shown.press('item-27-bowl-1');
    expect(text('item-27-bowl-1')).toContain(en.tapAgain);
    expect(await stored(shown, 'line bumped')).toEqual([]);
    await at(armed, 1100);
    expect(text('item-27-bowl-1')).toBe(before);
    expect(await stored(shown, 'line bumped')).toEqual([]);
    armed = Date.now();
    await shown.press('item-27-bowl-1');
    await at(armed, 900);
    expect(text('item-27-bowl-1')).toContain(en.tapAgain);
    await shown.press('item-27-bowl-1');
    expect(await stored(shown, 'line bumped')).toEqual([expect.objectContaining({ unit: { part: 'bowl', position: 1 } })]);
  });

  it('Mark all done asks for a second tap, resets after a second, and only a second tap within it readies the order', async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    await pay(shown, TAKEAWAY_STIR_FRY, 22);
    let armed = Date.now();
    await shown.press('ticket-22-all');
    expect(text('ticket-22-all')).toBe(en.tapAgain);
    expect(await stored(shown, 'kds ticket ready')).toEqual([]);
    await at(armed, 1100);
    expect(text('ticket-22-all')).toBe(en.markAll);
    expect(await stored(shown, 'kds ticket ready')).toEqual([]);
    armed = Date.now();
    await shown.press('ticket-22-all');
    await at(armed, 900);
    await shown.press('ticket-22-all');
    expect(await stored(shown, 'kds ticket ready')).toHaveLength(1);
  });

  it('a tap on another Done moves the ask there: the first one resets and neither is recorded', async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    await pay(shown, TWO_SOUPS_AND_A_TEA, 27);
    await shown.press('item-27-bowl-1');
    await shown.press('item-27-bowl-2');
    expect(text('item-27-bowl-1')).not.toContain(en.tapAgain);
    expect(text('item-27-bowl-2')).toContain(en.tapAgain);
    expect(await stored(shown, 'line bumped')).toEqual([]);
  });

  it("a team card's Done asks for a second tap, resets to Done after a second, and only a second tap within it records it", async () => {
    kitchen = await renderKitchen('kds-2');
    const shown = kitchen;
    await pay(shown, TWO_SOUPS_AND_A_TEA, 27);
    expect(text('card-27-bowl-1-done')).toBe(en.done);
    let armed = Date.now();
    await shown.press('card-27-bowl-1-done');
    expect(text('card-27-bowl-1-done')).toBe(en.tapAgain);
    expect(await stored(shown, 'line bumped')).toEqual([]);
    await at(armed, 1100);
    expect(text('card-27-bowl-1-done')).toBe(en.done);
    expect(await stored(shown, 'line bumped')).toEqual([]);
    armed = Date.now();
    await shown.press('card-27-bowl-1-done');
    await at(armed, 900);
    await shown.press('card-27-bowl-1-done');
    expect(await stored(shown, 'line bumped')).toHaveLength(1);
  });
});

describe('kitchen board, Served today', () => {
  it('shows each served order as its greyed ticket (buzzer, order number, served time, clips, items), and Recall puts it back on the board', async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    await pay(shown, TWO_SOUPS_AND_A_TEA, 27);
    await finish(shown, 'ticket-27-all');
    await shown.press('kds-history');
    const id = 'served-27';
    expect(text(`${id}-buzzer`)).toBe('27');
    expect(text(id)).toContain('Order 27');
    expect(text(`${id}-served`)).toMatch(/^Served \d\d:\d\d$/);
    expect(text(`${id}-bowl-1`)).toContain(en.doneWord);
    expect(text(`${id}-bowl-1`)).toContain(names.malaSoup);
    expect(text(`${id}-bowl-1`)).toContain(`Spice: ${names.hot}`);
    expect(text(`${id}-bowl-1`)).toContain(`g27${names.malaSoup}`);
    expect(text(`${id}-drink-1`)).toContain(names.thaiMilkTea);
    expect(document.querySelector(`[data-testid="${id}-recall"]`)?.getAttribute('aria-label')).toBe('Recall buzzer 27');
    await shown.press(`${id}-recall`);
    expect(await stored(shown, 'kds ticket recalled')).toHaveLength(1);
    expect(shown.has('history')).toBe(false);
    expect(shown.has('ticket-27')).toBe(true);
  });

  it('shows a served snack as its own line, with its count, and nothing on the bowl (K36)', async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    await pay(shown, SOUP_CHIPS_AND_A_TEA, 29, 0, 41);
    await finish(shown, 'ticket-29-all');
    await shown.press('kds-history');
    expect(text('served-29-snack-1')).toContain(en.doneWord);
    expect(text('served-29-snack-1')).toContain(names.potatoChips);
    expect(text('served-29-snack-1')).toContain('x2');
    expect(text('served-29-bowl-1')).not.toContain(names.potatoChips);
    expect(text('served-29-bowl-1')).not.toContain('No add-ons');
    expect(text('served-29-bowl-1')).not.toContain('Add:');
  });

  it('says so when nothing was served today', async () => {
    kitchen = await renderKitchen('kds-1');
    await kitchen.press('kds-history');
    expect(text('history')).toContain(en.noneServed);
  });
});

describe('kitchen board, a quiet kitchen: time passes with no tap and no new order', () => {
  const { warnMinutes, overdueMinutes, readyStripMinutes } = DEFAULT_KITCHEN_SETTINGS;

  it("a fresh order's timer counts up by itself", async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    await pay(shown, TAKEAWAY_STIR_FRY, 22);
    const first = secondsOn(text('ticket-22-timer'));
    await pastReread(shown);
    await pastReread(shown);
    expect(secondsOn(text('ticket-22-timer'))).toBeGreaterThanOrEqual(first + 2);
    await quietUntil(shown, Date.now() + 2 * MINUTE);
    expect(text('ticket-22-timer')).toMatch(/^2:\d\d$/);
  });

  it('an order turns SLOW when the clock passes the warn minutes and LATE at the overdue minutes', async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    const paidAt = Date.now();
    await pay(shown, TAKEAWAY_STIR_FRY, 31);
    await quietUntil(shown, paidAt + (warnMinutes - 0.5) * MINUTE);
    expect(text('ticket-31-timer')).toMatch(new RegExp(`^${String(warnMinutes - 1)}:\\d\\d$`));
    await quietUntil(shown, paidAt + warnMinutes * MINUTE + 5000);
    expect(text('ticket-31-timer')).toMatch(new RegExp(`^SLOW ${String(warnMinutes)}:0\\d$`));
    await quietUntil(shown, paidAt + overdueMinutes * MINUTE + 5000);
    expect(text('ticket-31-timer')).toMatch(new RegExp(`^LATE ${String(overdueMinutes)}:0\\d$`));
  });

  it('a team screen shows a cooking item going over its estimate', async () => {
    kitchen = await renderKitchen('kds-2');
    const shown = kitchen;
    const paidAt = Date.now();
    await pay(shown, TWO_SOUPS_AND_A_TEA, 27);
    expect(text('card-27-bowl-1')).toMatch(/0:\d\d of 4:00/);
    await quietUntil(shown, paidAt + 3.5 * MINUTE);
    expect(text('card-27-bowl-1')).toMatch(/3:\d\d of 4:00/);
    await quietUntil(shown, paidAt + 4 * MINUTE + 30_000);
    expect(text('card-27-bowl-1')).toMatch(/OVER 4:\d\d/);
    expect(text('card-27-bowl-1')).not.toContain('of 4:00');
  });

  it("a served number leaves the Ready strip after the outlet's ready-strip minutes", async () => {
    kitchen = await renderKitchen('kds-1');
    const shown = kitchen;
    await pay(shown, TAKEAWAY_STIR_FRY, 22);
    await finish(shown, 'ticket-22-all');
    const servedAt = Date.now();
    expect(shown.has('ready-22')).toBe(true);
    await quietUntil(shown, servedAt + (readyStripMinutes - 0.5) * MINUTE);
    expect(shown.has('ready-22')).toBe(true);
    await quietUntil(shown, servedAt + readyStripMinutes * MINUTE + 5000);
    expect(shown.has('ready-22')).toBe(false);
    expect(text('ready-none')).toBe(en.readyNone);
  });
});
