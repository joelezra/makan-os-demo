import { defineChecks, kindsOf, payloadOf } from '@makan/cli/kit';
import { onlinePayment } from '../../../seams/online-payment/port/index.ts';
import { AutomaticOfferPublished, OfferArchived, feature as crm } from '../../crm/domain/index.ts';
import { feature } from '../domain/index.ts';
import { aDraft, anOrderingOutlet, automaticOfferTermsOf, bowlAndTea, byKey, customer, emitting, lineIdOf, nextSlotStart, openSettings, railSystem, receiptCounterOf, totalNow } from './setup.ts';

const nowhere = '01a20000-0000-7000-8000-0000000e0e97';

const SIX_PORTIONS_AT_RM3_50_PER_50G_AND_A_RM3_50_TEA = 2_450;
const BOWL_AND_TEA = SIX_PORTIONS_AT_RM3_50_PER_50G_AND_A_RM3_50_TEA;

type Row = Readonly<Record<string, unknown>>;

/** A personal order's one share payment on the payment rail: the checkout the process opens, the rail's answers, the bill and the kitchen, and the staff's handover. */
export const paymentChecks = defineChecks(feature, (check) => [
  check("a guest pays a personal order by card: the lock prices it once, the rail's checkout opens, coming back finds it held, the bill and the kitchen follow with W call number 1, the money is taken, and staff mark it collected once", { writes: true }, async (t) => {
    const { outletId, menu: on } = await anOrderingOutlet(t);
    const diner = await aDraft(t, outletId);
    const ids = { bowl: lineIdOf(t, 1), tea: lineIdOf(t, 2) };
    t.expect(await t.run('start share payment', byKey(diner, { family: 'card', seenTotal: 0 }), customer)).toBeRefused('nothing on the order');
    payloadOf(await t.run('set diner lines', byKey(diner, { revision: 1, lines: bowlAndTea(on, ids, 1) }), customer), 'diner lines set');
    t.expect(await t.run('start share payment', byKey(diner, { family: 'card', seenTotal: 0 }), customer)).toBeRefused('bowl under minimum weight');
    t.expect(payloadOf(await t.run('set diner lines', byKey(diner, { revision: 2, lines: bowlAndTea(on, ids, 6) }), customer), 'diner lines set')).toMatchObject({ quote: { totals: { collected: BOWL_AND_TEA }, discounts: [] } });
    t.expect(await t.run('mark online order collected', { outletId, draftId: diner.draftId })).toBeRefused('not paid yet');
    t.expect(await t.run('mark online order collected', { outletId, draftId: nowhere })).toBeRefused('unknown online order');
    t.expect(await totalNow(t, diner)).toBe(BOWL_AND_TEA);

    await t.drill('open-checkout', 'held');
    const paying = await t.run('start share payment', byKey(diner, { family: 'card', seenTotal: BOWL_AND_TEA }), customer);
    t.expect(kindsOf(paying)).toEqual(['online draft locked', 'share payment started']);
    t.expect(payloadOf(paying, 'online draft locked')).toMatchObject({ draftId: diner.draftId, host: diner.dinerId, totals: { collected: BOWL_AND_TEA }, shares: [{ dinerId: diner.dinerId, amount: BOWL_AND_TEA }] });
    const paymentId = String(payloadOf(paying, 'share payment started')['paymentId']);
    t.expect(payloadOf(paying, 'share payment started')).toMatchObject({ draftId: diner.draftId, payer: diner.dinerId, shares: [diner.dinerId], amount: BOWL_AND_TEA, family: 'card' });

    const order = async () => (await t.show('online-orders', { draftId: diner.draftId }))[0];
    const opened = await t.eventually(async () => {
      const row = await order();
      t.expect(row).toMatchObject({ state: 'locked', total: BOWL_AND_TEA, payments: [{ paymentId, state: 'opened', amount: BOWL_AND_TEA }] });
      return ((row?.['payments'] ?? []) as readonly Row[])[0] ?? {};
    });
    const railRef = String(opened['railRef']);
    const checkout = opened['checkout'];
    t.expect((await t.show('share-payments')).find((row) => row['paymentId'] === paymentId)).toEqual({ paymentId, draftId: diner.draftId, outletId });
    t.expect((await t.show('online-draft-payments')).find((row) => row['draftId'] === diner.draftId)).toMatchObject({ state: 'locked', locked: { totals: { collected: BOWL_AND_TEA } }, payments: [{ paymentId, state: 'opened', railRef, tender: null }] });
    t.expect(kindsOf(await t.run('record checkout opened', { paymentId, railRef, checkout } as never, railSystem))).toEqual([]);
    t.expect(await t.run('record checkout opened', { paymentId: nowhere, railRef, checkout } as never, railSystem)).toBeRefused('unknown payment');

    t.expect(await t.run('start share payment', byKey(diner, { family: 'card', seenTotal: BOWL_AND_TEA }), customer)).toBeRefused('payment in flight');
    t.expect(await t.run('end online draft', byKey(diner, {}), customer)).toBeRefused('payment in flight');
    t.expect(await t.run('set diner lines', byKey(diner, { revision: 3, lines: bowlAndTea(on, ids, 7) }), customer)).toBeRefused('draft locked');
    t.expect(await t.run('return from checkout', byKey(diner, { paymentId: nowhere }), customer)).toBeRefused('unknown payment');
    t.expect(await t.run('record payment answer', { paymentId: nowhere, answer: { answer: 'released', railRef } } as never, railSystem)).toBeRefused('unknown payment');

    t.expect(payloadOf(await t.run('return from checkout', byKey(diner, { paymentId }), customer), 'returned from checkout')).toMatchObject({ paymentId, draftId: diner.draftId, payer: diner.dinerId });
    const paid = await t.eventually(async () => {
      const row = await order();
      t.expect(row).toMatchObject({ state: 'paid', callNumber: { kind: 'online', number: 1 }, total: BOWL_AND_TEA, due: { basis: 'kitchen load' }, kitchenBowls: [ids.bowl], payments: [{ paymentId, state: 'captured', railRef, scheme: 'visa' }] });
      return row;
    });
    t.expect(paid?.['lines']).toMatchObject([{ lineId: ids.bowl, quantity: { kind: 'portions', grams: 300 } }, { lineId: ids.tea, quantity: { kind: 'count', count: 1 } }]);
    t.expect(await t.observe(onlinePayment, railRef)).toMatchObject({ railRef, paymentId, captures: 1, stage: { is: 'captured' } });
    t.expect((await t.show('diner-view', { dinerId: diner.dinerId }))[0]).toMatchObject({ state: 'paid', total: BOWL_AND_TEA, share: { amount: BOWL_AND_TEA, state: 'captured' }, callNumber: { kind: 'online', number: 1 } });

    const held = { answer: 'held', railRef, rail: 'emulator', family: 'card', scheme: 'visa', releaseIs: 'hold dropped', matchingKey: `emu-pay-${railRef}` };
    t.expect(kindsOf(await t.run('record payment answer', { paymentId, answer: held } as never, railSystem))).toEqual([]);
    t.expect(kindsOf(await t.run('record payment answer', { paymentId, answer: { answer: 'captured', railRef, matchingKey: `emu-pay-${railRef}` } } as never, railSystem))).toEqual([]);
    t.expect(await t.run('record payment answer', { paymentId, answer: { ...held, railRef: 'emu-order-elsewhere' } } as never, railSystem)).toBeRefused('unknown payment');
    t.expect(kindsOf(await t.run('return from checkout', byKey(diner, { paymentId }), customer))).toEqual([]);
    t.expect(await t.run('start share payment', byKey(diner, { family: 'card', seenTotal: BOWL_AND_TEA }), customer)).toBeRefused('share not owed');
    t.expect(await t.run('end online draft', byKey(diner, {}), customer)).toBeRefused('payment in flight');

    t.expect(await receiptCounterOf(t, outletId)).toMatchObject({ last: 1, open: [diner.draftId] });
    t.expect(payloadOf(await t.run('mark online order collected', { outletId, draftId: diner.draftId }), 'order collected')).toMatchObject({ orderId: diner.draftId, draftId: diner.draftId, host: diner.dinerId, source: 'ordering site' });
    t.expect(kindsOf(await t.run('mark online order collected', { outletId, draftId: diner.draftId }))).toEqual([]);
    t.expect((await order())?.['state']).toBe('collected');
    t.expect((await t.show('diner-view', { dinerId: diner.dinerId }))[0]?.['state']).toBe('collected');
    t.expect(await receiptCounterOf(t, outletId)).toMatchObject({ last: 1, open: [] });
  }),

  check('a share the rail could not open, then a declined card, leave the share owed at the price locked; the host ends the order and what the rail still holds is given back', { writes: true }, async (t) => {
    const { outletId, menu: on } = await anOrderingOutlet(t);
    const diner = await aDraft(t, outletId);
    payloadOf(await t.run('set diner lines', byKey(diner, { revision: 1, lines: bowlAndTea(on, { bowl: lineIdOf(t, 1), tea: lineIdOf(t, 2) }, 6) }), customer), 'diner lines set');
    const view = async () => (await t.show('diner-view', { dinerId: diner.dinerId }))[0];

    await t.drill('open-checkout', 'provider-down');
    const first = String(payloadOf(await t.run('start share payment', byKey(diner, { family: 'card', seenTotal: BOWL_AND_TEA }), customer), 'share payment started')['paymentId']);
    await t.eventually(async () => {
      t.expect(await view()).toMatchObject({ state: 'locked', share: { amount: BOWL_AND_TEA, state: 'owed' }, payments: [{ paymentId: first, state: 'declined', railRef: null }] });
    });

    await t.drill('open-checkout', 'declined');
    t.expect(await t.run('start share payment', byKey(diner, { family: 'qr', seenTotal: BOWL_AND_TEA + 5 }), customer)).toBeRefused('total changed');
    const again = await t.run('start share payment', byKey(diner, { family: 'card', seenTotal: BOWL_AND_TEA }), customer);
    t.expect(kindsOf(again)).toEqual(['share payment started']);
    const second = String(payloadOf(again, 'share payment started')['paymentId']);
    t.expect(kindsOf(await t.run('return from checkout', byKey(diner, { paymentId: second }), customer))).toEqual(['returned from checkout']);
    await t.eventually(async () => {
      t.expect(await view()).toMatchObject({ share: { state: 'owed' }, payments: [{ paymentId: first, state: 'declined' }, { paymentId: second, state: 'declined' }] });
    });

    t.expect(kindsOf(await t.run('end online draft', byKey(diner, {}), customer))).toEqual(['online draft ended']);
    await t.eventually(async () => {
      t.expect(await view()).toMatchObject({ state: 'ended', endedBecause: 'by host', payments: [{ paymentId: first, state: 'declined' }, { paymentId: second, state: 'released' }] });
    });
    t.expect((await t.show('online-orders', { draftId: diner.draftId }))[0]).toMatchObject({ state: 'ended', callNumber: null, payments: [{ state: 'declined' }, { state: 'released' }] });
    t.expect(kindsOf(await t.run('return from checkout', byKey(diner, { paymentId: second }), customer))).toEqual([]);
  }),

  check('a pickup slot counts its paid orders: once full, a new order for it and a share in it are refused, and the bill is due at the slot', { writes: true }, async (t) => {
    const { outletId, menu: on } = await anOrderingOutlet(t, openSettings(1));
    const slotStart = nextSlotStart();
    if (slotStart === null) {
      t.expect(await t.show('pickup-slots', { outletId })).toEqual([]);
      return;
    }
    const when = { kind: 'slot', slotStart } as const;
    const first = await aDraft(t, outletId, when);
    const second = await aDraft(t, outletId, when);
    for (const diner of [first, second]) payloadOf(await t.run('set diner lines', byKey(diner, { revision: 1, lines: bowlAndTea(on, { bowl: lineIdOf(t, 1), tea: lineIdOf(t, 2) }, 6) }), customer), 'diner lines set');
    t.expect(await t.show('pickup-slots', { outletId })).toEqual([]);

    await t.drill('open-checkout', 'held');
    const paymentId = String(payloadOf(await t.run('start share payment', byKey(first, { family: 'card', seenTotal: BOWL_AND_TEA }), customer), 'share payment started')['paymentId']);
    t.expect(kindsOf(await t.run('return from checkout', byKey(first, { paymentId }), customer))).toEqual(['returned from checkout']);
    await t.eventually(async () => {
      t.expect((await t.show('online-orders', { draftId: first.draftId }))[0]).toMatchObject({ state: 'paid', when, due: { basis: 'slot start', at: slotStart } });
    });
    t.expect(await t.show('pickup-slots', { outletId })).toEqual([{ outletId, slotStart, orders: 1 }]);
    t.expect(await t.run('start online draft', { outletId, fulfilment: 'pickup', when, displayName: 'Ben', entry: null } as never, customer)).toBeRefused('pickup slot full');
    t.expect(await t.run('start share payment', byKey(second, { family: 'card', seenTotal: BOWL_AND_TEA }), customer)).toBeRefused('pickup slot full');
    t.expect(kindsOf(await t.run('end online draft', byKey(second, {}), customer))).toEqual(['online draft ended']);
  }),

  check("saving the lines and the lock price an order alike with the group's live automatic offers: one published for pickup takes 10% off, the page is quoted that total before Pay, and once archived the offer is no longer live", { writes: true }, async (t) => {
    const offers = t.alongside(crm);
    const terms = {
      conditions: [{ kind: 'dining modes', modes: ['pickup'] }],
      reward: { kind: 'flat', benefit: { kind: 'percent off', percent: 10, capSen: null } },
      limits: { usesPerMember: null, usesInAll: null, budgetSen: null },
      priority: 10,
      stackable: false,
      validity: { from: '2026-01-01', until: null },
      control: null,
    };
    const name = `Check pickup 10% ${t.freshPhone().slice(-6)}`;
    const published = await offers.run(emitting(crm, AutomaticOfferPublished), { name, given: { kind: 'automatically', terms } } as never);
    const offerId = String(payloadOf(published, AutomaticOfferPublished.kind)['offerId']);
    t.expect((await automaticOfferTermsOf(t)).find((entry) => entry.offer.offerId === offerId)).toMatchObject({ offer: { offerId, revision: 1 }, name, terms: { reward: { kind: 'flat' } } });

    const { outletId, menu: on } = await anOrderingOutlet(t);
    const diner = await aDraft(t, outletId);
    const saved = payloadOf(await t.run('set diner lines', byKey(diner, { revision: 1, lines: bowlAndTea(on, { bowl: lineIdOf(t, 1), tea: lineIdOf(t, 2) }, 6) }), customer), 'diner lines set');
    t.expect(saved).toMatchObject({ quote: { totals: { collected: BOWL_AND_TEA - 245 }, discounts: [{ source: { kind: 'offer', offer: { offerId, revision: 1 } }, amount: 245 }] } });
    const total = await totalNow(t, diner);
    t.expect(total).toBe(BOWL_AND_TEA - 245);
    await t.drill('open-checkout', 'provider-down');
    const locked = payloadOf(await t.run('start share payment', byKey(diner, { family: 'card', seenTotal: total }), customer), 'online draft locked');
    t.expect(locked).toMatchObject({ totals: { collected: total }, discounts: [{ source: { kind: 'offer', offer: { offerId, revision: 1 } }, amount: 245 }] });

    payloadOf(await offers.run(emitting(crm, OfferArchived), { offerId }), OfferArchived.kind);
    t.expect((await automaticOfferTermsOf(t)).some((entry) => entry.offer.offerId === offerId)).toBe(false);
    await t.eventually(async () => {
      t.expect((await t.show('diner-view', { dinerId: diner.dinerId }))[0]).toMatchObject({ share: { state: 'owed' } });
    });
    t.expect(kindsOf(await t.run('end online draft', byKey(diner, {}), customer))).toEqual(['online draft ended']);
  }),
]);
