import { describe, expect, it } from 'vitest';
import type { DinerLines, DinerViewRow, PickupSlotRow } from '../../domain/index.ts';
import { readLines } from '../../domain/values.ts';
import { checkoutLinkOf, lockedQuoteOf, saveLines, stageOf, startDraft, startPayment, waitForStage, type OrderAnswer, type OrderCloud, type OrderCommand } from '../order-flow.ts';
import { forgetHeld, keepHeld, readHeld, type HeldDraft } from '../session.ts';
import { t } from '../site-strings.ts';
import { pickupSlotsOf } from '../slots.ts';
import { draftPriceOf, emptyTray, fullnessOf, gramsOf, groupsOn, isDraftProblem, linesOf, withChoice, minimumGrams, per50gOf, siteMenuOf, trayOf, trayReady, withCount, withNewBowl, withPortions, type SiteMenuRow, type TrayDraft } from '../tray.ts';

const OUTLET = '01a20000-0000-7000-8000-0000000000a1';
const listing = (listingId: string, price: unknown, position: number, cabinetPlace: { cabinet: number; trayPosition: number } | null = null) => ({ listingId, price, position, optionGroups: [], cabinetPlace });
const item = (itemId: string, name: string, category: string | null, listings: readonly unknown[], more: Record<string, unknown> = {}) => ({ itemId, name, nameMs: null, nameZh: null, category, pieceGrams: null, image: null, look: null, listings, ...more });

const menuRow = {
  menuItems: [
    item('mala', 'Kampong Mala Soup', null, [listing('mala', { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true }, 1)]),
    item('dry', 'Kampong Mala Stir-Fry', null, [listing('dry', { section: 'base', senPer100g: 700, fixedAmount: 300, spice: true }, 2)]),
    item('clear', 'Clear Soup', null, [listing('clear', { section: 'base', senPer100g: 710, fixedAmount: 0, spice: false }, 3)]),
    item('medium', 'Medium', null, [listing('medium', { section: 'spice', chillies: 2 }, 1)]),
    item('mild', 'Mild', null, [listing('mild', { section: 'spice', chillies: 1 }, 2)]),
    item('lotus', 'Lotus Root', 'Vegetables & Mushrooms', [listing('lotus', { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 350, label: null } }, 9, { cabinet: 1, trayPosition: 3 })], { nameMs: 'Akar Teratai' }),
    item('ball', 'Fish Ball', 'Balls & Eggs', [listing('ball', { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 350, label: 'about 3 pcs' } }, 1, { cabinet: 1, trayPosition: 7 })]),
    item('ramen', 'Japanese Ramen', 'Noodles & Tofu', [listing('ramen', { section: 'ingredient', sold: { per: 'piece', price: 700 } }, 4)], { pieceGrams: 60 }),
    item('chips', 'Lotus Chips', 'Fried Items', [listing('chips', { section: 'add-on', unitPrice: 600 }, 1)]),
    item('tea', 'Thai Milk Tea', 'Drinks', [listing('tea', { section: 'drink', unitPrice: 700 }, 1)]),
    item('rice', 'White Rice', null, []),
  ],
  categories: [{ category: 'Vegetables & Mushrooms', nameMs: 'Sayur & Cendawan', nameZh: '蔬菜菌菇' }],
  optionGroups: [],
  soldOut: [{ outletId: OUTLET, items: ['ball'] }],
} as unknown as SiteMenuRow;

const menu = siteMenuOf(menuRow, OUTLET, 'en', (mediaId) => `/media/${mediaId}`);

describe('the menu an outlet shows', () => {
  it('splits bases, spice levels by heat, ingredient tabs in cabinet order and the sides before the drinks', () => {
    expect(menu.bases.map((base) => [base.listingId, base.spicy, base.fixedAmount])).toEqual([
      ['clear', false, 0],
      ['mala', true, 0],
      ['dry', true, 300],
    ]);
    expect(menu.spices.map((spice) => spice.listingId)).toEqual(['mild', 'medium']);
    expect(menu.tabs.map((tab) => [tab.id, tab.label, tab.ingredients.map((one) => one.listingId)])).toEqual([
      ['Vegetables & Mushrooms', 'Vegetables & Mushrooms', ['lotus']],
      ['Balls & Eggs', 'Balls & Eggs', ['ball']],
      ['Noodles & Tofu', 'Noodles & Tofu', ['ramen']],
    ]);
    expect(menu.counted.map((one) => [one.listingId, one.kind])).toEqual([
      ['chips', 'snack'],
      ['tea', 'drink'],
    ]);
  });

  it('marks an item sold out at this outlet only, and names items and tabs in the page language', () => {
    expect(menu.tabs[1]?.ingredients[0]?.soldOut).toBe(true);
    expect(siteMenuOf(menuRow, '01a20000-0000-7000-8000-0000000000a2', 'en', String).tabs[1]?.ingredients[0]?.soldOut).toBe(false);
    const malay = siteMenuOf(menuRow, OUTLET, 'ms', String);
    expect(malay.tabs[0]?.label).toBe('Sayur & Cendawan');
    expect(malay.tabs[0]?.ingredients[0]?.name).toBe('Akar Teratai');
  });

  it("reads the bowl's tariff per 50 g (J03), and an ingredient by its scoop's grams", () => {
    expect(per50gOf({ senPer100g: 700 })).toBe(350);
    expect(per50gOf({ senPer100g: 385 })).toBe(193);
    const [veg, , noodles] = menu.tabs.map((tab) => tab.ingredients[0]);
    expect(veg).toMatchObject({ per: 'portion', gramsEach: 50 });
    expect(noodles).toMatchObject({ per: 'piece', gramsEach: 60 });
  });
});

describe('the tray', () => {
  const bowl = (tray: ReturnType<typeof emptyTray>) => tray.bowls[0] ?? { bowlId: 'none', base: null, spice: null, fill: {}, choices: {} };
  const start = { ...emptyTray('b1'), bowls: [{ ...bowl(emptyTray('b1')), base: 'dry', spice: 'medium' }] };

  const priced = (tray: TrayDraft) => {
    const price = draftPriceOf(menu, tray);
    if (isDraftProblem(price)) throw new Error(price.refusal);
    return price;
  };

  it("prices a bowl the kiosk way: its grams at its base's tariff, plus the base's fixed amount, whatever the scoop's own price", () => {
    const filled = withPortions(withPortions(start, 'b1', 'lotus', 3), 'b1', 'ramen', 1);
    expect(gramsOf(menu, bowl(filled))).toBe(210);
    expect(priced(filled)).toEqual({ bowls: { b1: 1_470 + 300 }, total: 1_770 });
    expect(priced(start)).toEqual({ bowls: {}, total: 0 });
  });

  it("totals as the lock does, with the money engine's rounding to 5 sen", () => {
    const clear = { ...emptyTray('b1'), bowls: [{ ...bowl(emptyTray('b1')), base: 'clear', spice: null }] };
    const filled = withPortions(withPortions(clear, 'b1', 'lotus', 3), 'b1', 'ramen', 1);
    expect(priced(filled)).toEqual({ bowls: { b1: 1_491 }, total: 1_490 });
  });

  it('says why a tray cannot be priced once something in it sold out', () => {
    const problem = draftPriceOf(menu, withPortions(start, 'b1', 'ball', 2));
    expect(isDraftProblem(problem) ? problem.refusal : null).toBe('sold out');
  });

  it('is ready only when every bowl reaches the minimum on its own', () => {
    const one = withPortions(start, 'b1', 'lotus', 4);
    expect(trayReady(menu, one, 200)).toBe(true);
    const two = withNewBowl(one, 'b2');
    expect(two.bowls[1]).toMatchObject({ base: 'dry', spice: 'medium', fill: {} });
    expect(trayReady(menu, withPortions(two, 'b2', 'lotus', 1), 200)).toBe(false);
    expect(fullnessOf(50, 200)).toEqual({ kind: 'short', missing: 150 });
    expect(fullnessOf(400, 200)).toEqual({ kind: 'big' });
  });

  it('sends each filled bowl and the counted lines, and comes back the same from the diner view', () => {
    const tray = withCount(withCount(withPortions(start, 'b1', 'lotus', 4), 'tea', 2, 'l1'), 'chips', 1, 'l2');
    const lines = linesOf(menu, tray);
    expect(lines).toEqual({
      bowls: [{ bowlId: 'b1', base: 'dry', spice: 'medium', fill: [{ ingredient: 'lotus', portions: 4 }], choices: [] }],
      drinks: [{ lineId: 'l1', listing: 'tea', choices: [], count: 2 }],
      snacks: [{ lineId: 'l2', listing: 'chips', choices: [], count: 1 }],
    });
    expect(priced(tray)).toEqual({ bowls: { b1: 1_400 + 300 }, total: 1_700 + 2 * 700 + 600 });
    expect(trayOf(lines as unknown as DinerViewRow['lines'], 'b9')).toEqual(tray);
    expect(withCount(tray, 'tea', -2, 'x').counted['tea']).toBeUndefined();
  });
});

describe('the options on a bowl (Joel 2026-12-15)', () => {
  const option = (optionId: string, name: string, price: number) => ({ optionId, name, nameMs: null, nameZh: null, price, usesItem: null });
  const group = (optionGroupId: string, name: string, max: number, mostOfOne: number, onlyWith: string | null, options: readonly unknown[]) => ({ optionGroupId, name, nameMs: null, nameZh: null, min: 0, max, mostOfOne, defaultOption: null, shownAs: 'chips', onlyWith, options });
  const withGroups = {
    ...menuRow,
    menuItems: menuRow.menuItems.map((one) => (one.itemId === 'mala' ? { ...one, listings: one.listings.map((at) => ({ ...at, optionGroups: ['addons', 'cooked'] })) } : one)),
    optionGroups: [group('addons', 'Add-ons', 4, 2, null, [option('egg', 'Scrambled egg', 300), option('cheese', 'Cheese', 300)]), group('cooked', 'Lotus root (optional)', 1, 1, 'lotus', [option('boiled', 'Boiled', 0), option('fried', 'Fried', 0)])],
  } as unknown as SiteMenuRow;
  const optioned = siteMenuOf(withGroups, OUTLET, 'en', String);
  const bowl = (tray: TrayDraft) => tray.bowls[0] ?? { bowlId: 'none', base: null, spice: null, fill: {}, choices: {} };
  const filled = withPortions({ ...emptyTray('b1'), bowls: [{ bowlId: 'b1', base: 'mala', spice: 'medium', fill: {}, choices: {} }] }, 'b1', 'ramen', 4);
  const addOns = optioned.bases.find((one) => one.listingId === 'mala')?.groups[0];
  const cooked = optioned.bases.find((one) => one.listingId === 'mala')?.groups[1];
  if (addOns === undefined || cooked === undefined) throw new Error('the soup holds both groups');

  it('takes up to two of each add-on and both, each paid one priced into the bowl, and no more than two of one', () => {
    const two = withChoice(withChoice(filled, 'b1', addOns, 'egg', 2), 'b1', addOns, 'cheese', 1);
    expect(withChoice(two, 'b1', addOns, 'egg', 3).bowls[0]?.choices).toEqual({ cheese: 1, egg: 2 });
    expect(linesOf(optioned, two).bowls[0]?.choices).toEqual([
      { option: 'egg', count: 2 },
      { option: 'cheese', count: 1 },
    ]);
    const plain = draftPriceOf(optioned, filled);
    const withEggs = draftPriceOf(optioned, two);
    if (isDraftProblem(plain) || isDraftProblem(withEggs)) throw new Error('both price');
    expect(withEggs.total - plain.total).toBe(900);
  });

  it('asks Lotus root (optional) only of a bowl with lotus root in it, and sends no lotus choice for a bowl without', () => {
    expect(groupsOn(optioned, bowl(filled)).map((one) => one.optionGroupId)).toEqual(['addons']);
    const withLotus = withPortions(filled, 'b1', 'lotus', 1);
    expect(groupsOn(optioned, bowl(withLotus)).map((one) => one.optionGroupId)).toEqual(['addons', 'cooked']);
    const fried = withChoice(withChoice(withLotus, 'b1', cooked, 'boiled', 1), 'b1', cooked, 'fried', 1);
    expect(fried.bowls[0]?.choices).toEqual({ fried: 1 });
    expect(linesOf(optioned, fried).bowls[0]?.choices).toEqual([{ option: 'fried', count: 1 }]);
    expect(linesOf(optioned, withPortions(fried, 'b1', 'lotus', -1)).bowls[0]?.choices).toEqual([]);
    const sent = { bowls: [{ bowlId: 'b1', base: 'mala', spice: 'medium', fill: [{ ingredient: 'ramen', portions: 4 }], choices: [{ option: 'fried', count: 1 }] }], drinks: [], snacks: [] } as unknown as DinerLines;
    expect(readLines(sent, withGroups, OUTLET, false)).toMatchObject({ refusal: 'choice not allowed' });
  });
});

describe('the pickup slots', () => {
  const settings = { from: '11:30', until: '13:00', slotMinutes: 15, leadMinutes: 20, ordersPerSlot: 2 } as const;
  const taken = [{ outletId: OUTLET, slotStart: '2026-12-14T04:15:00.000Z', orders: 2 }] as unknown as PickupSlotRow[];

  it('offers each slot from the lead time on, in the outlet clock, a full one marked', () => {
    const slots = pickupSlotsOf(settings as never, taken, new Date('2026-12-14T03:35:00Z'), '2026-12-14', '+08:00');
    expect(slots.map((slot) => [slot.time, slot.full])).toEqual([
      ['12:00', false],
      ['12:15', true],
      ['12:30', false],
      ['12:45', false],
    ]);
    expect(slots[0]?.slotStart).toBe('2026-12-14T12:00:00+08:00');
  });
});

describe('the held draft', () => {
  const held: HeldDraft = { groupId: 'g', outletId: OUTLET, dinerKey: 'K1', draftId: 'd', dinerId: 'n', displayName: 'Aisha', when: { kind: 'asap' }, revision: 2, tray: emptyTray('b1'), family: null, paymentId: null };

  it('survives a reload and is forgotten, and anything else held reads as none', () => {
    const kept = new Map<string, string>();
    const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
    keepHeld(storage, held);
    expect(readHeld(storage, 'g')).toEqual(held);
    expect(readHeld(storage, 'other')).toBeNull();
    storage.setItem('makan.ordering-site.order.g', '{"groupId":"g"}');
    expect(readHeld(storage, 'g')).toBeNull();
    forgetHeld(storage, 'g');
    expect(readHeld(storage, 'g')).toBeNull();
  });
});

type Sent = { readonly name: OrderCommand; readonly body: unknown; readonly dinerKey: string | null };

function cloudOf(answers: Partial<Record<OrderCommand, OrderAnswer<OrderCommand>[]>>, views: (DinerViewRow | null)[] = []): OrderCloud & { readonly sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    sent,
    issue: (name, body, _commandId, dinerKey) => {
      sent.push({ name, body, dinerKey });
      return Promise.resolve((answers[name]?.shift() ?? { outcome: 'other' }) as never);
    },
    dinerView: () => Promise.resolve(views.shift() ?? null),
  };
}

const view = (more: Partial<Record<keyof DinerViewRow, unknown>>) => ({ state: 'open', revision: 0, payments: [], callNumber: null, due: null, ...more }) as unknown as DinerViewRow;

describe('the order flow', () => {
  const start = { groupId: 'g', outletId: OUTLET, when: { kind: 'asap' } as HeldDraft['when'], displayName: 'Aisha', tray: emptyTray('b1') };
  let ids = 0;
  const newId = () => `c${String((ids += 1))}`;

  it('starts a pickup draft and keeps the minted diner key and the host diner', async () => {
    const cloud = cloudOf({ 'start online draft': [{ outcome: 'accepted', events: [{ kind: 'online draft started', payload: { draftId: 'd1', hostDinerId: 'n1' } }], minted: ['KEY'] }] });
    const step = await startDraft(cloud, start, 'c0');
    expect(step).toMatchObject({ ok: true, value: { dinerKey: 'KEY', draftId: 'd1', dinerId: 'n1', revision: 0 } });
    expect(cloud.sent[0]).toMatchObject({ name: 'start online draft', body: { fulfilment: 'pickup', when: { kind: 'asap' } }, dinerKey: null });
  });

  it('says a full slot in the diner words', async () => {
    const cloud = cloudOf({ 'start online draft': [{ outcome: 'refused', refusal: 'pickup slot full' }] });
    expect(await startDraft(cloud, start, 'c0')).toEqual({ ok: false, problem: 'slotFull' });
  });

  it('sends the lines at the next revision, and past a newer one on stale lines', async () => {
    const held = { ...(await startDraft(cloudOf({ 'start online draft': [{ outcome: 'accepted', events: [{ kind: 'online draft started', payload: { draftId: 'd1', hostDinerId: 'n1' } }], minted: ['KEY'] }] }), start, 'c0')) } as { ok: true; value: HeldDraft };
    const cloud = cloudOf({ 'set diner lines': [{ outcome: 'refused', refusal: 'stale lines' }, { outcome: 'accepted', events: [] }] }, [view({ revision: 4 })]);
    const step = await saveLines(cloud, held.value, start.tray, { bowls: [], drinks: [], snacks: [] }, newId);
    expect(step).toMatchObject({ ok: true, value: { held: { revision: 5 }, quote: null } });
    expect(cloud.sent.map((one) => (one.body as { revision: number }).revision)).toEqual([1, 5]);
    expect(cloud.sent.every((one) => one.dinerKey === 'KEY')).toBe(true);
  });

  it("holds a bowl to the outlet's own minimum, the one the cloud checks, and to the kiosk's default where the outlet set none", () => {
    expect(minimumGrams({ minimumGrams: 300 })).toBe(300);
    expect(minimumGrams({ minimumGrams: null })).toBe(200);
    expect(minimumGrams(undefined)).toBe(200);
  });

  it("hands back the cloud's quote for the saved lines, automatic offers taken off, so the first Pay asks the total the cloud will take", async () => {
    const held: HeldDraft = { ...start, dinerKey: 'KEY', draftId: 'd1', dinerId: 'n1', revision: 1, family: null, paymentId: null };
    const saved = { kind: 'diner lines set', payload: { revision: 2, quote: { totals: { collected: 1_850 }, discounts: [{ amount: 200 }, { amount: 50 }] } } };
    const step = await saveLines(cloudOf({ 'set diner lines': [{ outcome: 'accepted', events: [saved] }] }), held, start.tray, { bowls: [], drinks: [], snacks: [] }, newId);
    expect(step).toMatchObject({ ok: true, value: { held: { revision: 2 }, quote: { total: 1_850, offers: 250 } } });
  });

  it('hands back no quote for a save the cloud answered without one, so the page prices the lines from the menu again and never shows a zero total', async () => {
    const held: HeldDraft = { ...start, dinerKey: 'KEY', draftId: 'd1', dinerId: 'n1', revision: 1, family: null, paymentId: null };
    for (const payload of [{ revision: 2 }, { revision: 2, quote: null }, { revision: 2, quote: { totals: {}, discounts: [] } }]) {
      const step = await saveLines(cloudOf({ 'set diner lines': [{ outcome: 'accepted', events: [{ kind: 'diner lines set', payload }] }] }), held, start.tray, { bowls: [], drinks: [], snacks: [] }, newId);
      expect(step).toMatchObject({ ok: true, value: { held: { revision: 2 }, quote: null } });
    }
  });

  it('starts the payment at the total seen, then follows the diner view to the checkout and to paid', async () => {
    const held: HeldDraft = { ...start, dinerKey: 'KEY', draftId: 'd1', dinerId: 'n1', revision: 1, family: null, paymentId: null };
    const cloud = cloudOf({ 'start share payment': [{ outcome: 'accepted', events: [{ kind: 'online draft locked', payload: {} }, { kind: 'share payment started', payload: { paymentId: 'p1' } }] }] }, [
      view({ state: 'locked', payments: [{ paymentId: 'p1', state: 'started', checkout: null }] }),
      view({ state: 'locked', payments: [{ paymentId: 'p1', state: 'opened', checkout: { kind: 'hosted', url: 'https://pay.example.com/c/1' } }] }),
    ]);
    const paying = await startPayment(cloud, held, 'qr', 2_200, 'c1');
    expect(paying).toMatchObject({ ok: true, value: { paymentId: 'p1', family: 'qr' } });
    expect(cloud.sent[0]?.body).toEqual({ family: 'qr', seenTotal: 2_200 });
    const stage = await waitForStage(cloud, (paying as { value: HeldDraft }).value, (one) => one.kind !== 'opening', () => Promise.resolve(), 5);
    expect(stage).toEqual({ kind: 'checkout', url: 'https://pay.example.com/c/1' });
    expect(stageOf(view({ state: 'paid', callNumber: { kind: 'online', number: 7 }, due: { basis: 'slot start', at: '2026-12-14T04:30:00Z' } }), 'p1')).toEqual({ kind: 'paid', callNumber: 7, readyAt: '2026-12-14T04:30:00Z' });
    expect(stageOf(view({ state: 'locked', payments: [{ paymentId: 'p1', state: 'declined', checkout: null }] }), 'p1')).toEqual({ kind: 'declined' });
    expect(stageOf(view({ state: 'locked', payments: [{ paymentId: 'p1', state: 'declined', checkout: null, declinedBecause: 'online payment off' }] }), 'p1')).toEqual({ kind: 'online payment off' });
  });

  it("prices a locked draft the page comes back to at the diner's locked share, offers already off, so Pay asks what the checkout takes", () => {
    expect(lockedQuoteOf(view({ state: 'locked', share: { amount: 1_800, state: 'declined' }, total: 2_000 }))).toEqual({ total: 1_800, offers: 0 });
    expect(lockedQuoteOf(view({ state: 'open', share: null }))).toBeNull();
    expect(lockedQuoteOf(null)).toBeNull();
  });

  it('brings back the total the cloud priced when an offer or a price changed it', async () => {
    const held: HeldDraft = { ...start, dinerKey: 'KEY', draftId: 'd1', dinerId: 'n1', revision: 1, family: null, paymentId: null };
    const cloud = cloudOf({ 'start share payment': [{ outcome: 'refused', refusal: 'total changed', detail: { total: 1_935 } }, { outcome: 'refused', refusal: 'total changed' }] });
    expect(await startPayment(cloud, held, 'card', 2_200, 'c1')).toEqual({ ok: false, problem: 'totalChanged', total: 1_935 });
    expect(await startPayment(cloud, held, 'card', 1_935, 'c2')).toEqual({ ok: false, problem: 'totalChanged' });
  });
});

describe('the payment-off note', () => {
  it('says only that online payment is off before the diner taps Pay, and that nothing was charged only after a tap the cloud refused', () => {
    expect(t.problem.onlinePaymentOff(false)).toBe("Online payment isn't open yet.");
    expect(t.problem.onlinePaymentOff(false)).not.toMatch(/charged/i);
    expect(t.problem.onlinePaymentOff(true)).toBe("Online payment isn't open yet. Nothing was charged.");
  });
});

describe('checkoutLinkOf', () => {
  const here = { href: 'https://order.example.com/o/trx?slot=9', origin: 'https://order.example.com', pathname: '/o/trx', search: '?slot=9' };

  it('adds the way back to our own emulated checkout', () => {
    expect(checkoutLinkOf('/emulated/checkout?payment=p1', here)).toBe('/emulated/checkout?payment=p1&back=%2Fo%2Ftrx%3Fslot%3D9');
    expect(checkoutLinkOf('https://order.example.com/emulated/checkout', here)).toBe('https://order.example.com/emulated/checkout?back=%2Fo%2Ftrx%3Fslot%3D9');
  });

  it('leaves a payment provider link on another origin exactly as it came', () => {
    const signed = 'https://pay.provider.example.com/checkout?id=abc&signature=x1y2';
    expect(checkoutLinkOf(signed, here)).toBe(signed);
  });
});
