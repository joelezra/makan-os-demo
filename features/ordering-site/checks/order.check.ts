import { defineChecks, kindsOf, payloadOf } from '@makan/cli/kit';
import { ItemMarkedAvailable, ItemMarkedSoldOut, MarkItemAvailable, MarkItemSoldOut, feature as menu } from '../../menu-catalogue/domain/index.ts';
import { feature } from '../domain/index.ts';
import { aDraft, anOrderingOutlet, bowlAndTea, byKey, customer, lineIdOf, openDraftsOf, openSettings } from './setup.ts';

const nowhere = '01a20000-0000-7000-8000-0000000e0e98';

/** A personal order before it is paid: started, filled, read back, the sold-out demand it saw, and ended by its host or left alone by the clock. */
export const orderChecks = defineChecks(feature, (check) => [
  check("a guest starts a personal order, fills it at a revision and reads it back; a stale or repeated write, a choice no group offers and an unknown diner key are refused or change nothing; the host ends it and it takes no more", { writes: true }, async (t) => {
    const { outletId, menu: on } = await anOrderingOutlet(t);
    const start = { fulfilment: 'pickup', when: { kind: 'asap' }, displayName: 'Aisha', entry: { kind: 'direct', campaignId: null } } as const;
    t.expect(await t.run('start online draft', { ...start, outletId: nowhere }, customer)).toBeRefused('unknown outlet');
    t.expect(await t.run('start online draft', { ...start, outletId, when: { kind: 'slot', slotStart: '2026-01-01T12:00:00+08:00' } } as never, customer)).toBeRefused('pickup slot not offered');

    const diner = await aDraft(t, outletId);
    t.expect((await t.show('diner-view', { dinerId: diner.dinerId }))[0]).toMatchObject({ draftId: diner.draftId, outletId, host: true, state: 'open', revision: 0, lines: { bowls: [], drinks: [], snacks: [] }, share: null, payments: [] });
    t.expect((await t.show('online-orders', { draftId: diner.draftId }))[0]).toMatchObject({ draftId: diner.draftId, outletId, host: diner.dinerId, state: 'open', fulfilment: 'pickup', placedAt: null, callNumber: null });
    t.expect((await t.show('online-orders', { outletId })).map((row) => row['draftId'])).toEqual([diner.draftId]);

    const ids = { bowl: lineIdOf(t, 1), tea: lineIdOf(t, 2) };
    const one = bowlAndTea(on, ids, 6);
    const set = await t.run('set diner lines', byKey(diner, { revision: 1, lines: one }), customer);
    t.expect(payloadOf(set, 'diner lines set')).toMatchObject({ draftId: diner.draftId, dinerId: diner.dinerId, revision: 1, lines: { bowls: [{ bowlId: ids.bowl, fill: [{ ingredient: on.ingredient, portions: 6 }] }] } });
    t.expect(kindsOf(await t.run('set diner lines', byKey(diner, { revision: 1, lines: one }), customer))).toEqual([]);
    t.expect(await t.run('set diner lines', byKey(diner, { revision: 1, lines: bowlAndTea(on, ids, 4) }), customer)).toBeRefused('stale lines');
    t.expect((await t.show('diner-view', { dinerId: diner.dinerId }))[0]).toMatchObject({ revision: 1, lines: { bowls: [{ bowlId: ids.bowl }], drinks: [{ lineId: ids.tea, count: 1 }] } });

    const two = bowlAndTea(on, ids, 6, 2);
    t.expect(kindsOf(await t.run('set diner lines', byKey(diner, { revision: 2, lines: two }), customer))).toEqual(['diner lines set']);
    t.expect(await t.run('set diner lines', byKey(diner, { revision: 1, lines: one }), customer)).toBeRefused('stale lines');
    const unoffered = { ...two, drinks: [{ lineId: ids.tea, listing: on.drink, choices: [{ option: nowhere, count: 1 }], count: 1 }] };
    t.expect(await t.run('set diner lines', byKey(diner, { revision: 3, lines: unoffered }), customer)).toBeRefused('choice not allowed');
    t.expect(await t.run('set diner lines', byKey(diner, { revision: 3, lines: { ...two, drinks: [{ lineId: ids.tea, listing: nowhere, choices: [], count: 1 }] } }), customer)).toBeRefused('not on the ordering site');
    t.expect(await t.run('set diner lines', byKey({ code: '0000000000' }, { revision: 3, lines: two }), customer)).toBeRefused('unknown diner');
    t.expect((await t.show('diner-view', { dinerId: diner.dinerId }))[0]).toMatchObject({ revision: 2, lines: { drinks: [{ count: 2 }] } });

    t.expect((await openDraftsOf(t)).find((draft) => draft.draftId === diner.draftId)).toMatchObject({ outletId, host: diner.dinerId, lockedAt: null, inFlight: [] });
    t.expect((await t.show('online-draft-payments')).find((row) => row['draftId'] === diner.draftId)).toMatchObject({ state: 'open', diners: [{ dinerId: diner.dinerId, lines: { drinks: [{ count: 2 }] } }], locked: null, payments: [] });

    t.expect(await t.run('end online draft', byKey({ code: '0000000000' }, {}), customer)).toBeRefused('unknown diner');
    t.expect(payloadOf(await t.run('end online draft', byKey(diner, {}), customer), 'online draft ended')).toMatchObject({ draftId: diner.draftId, host: diner.dinerId, reason: 'by host' });
    t.expect(await t.run('end online draft', byKey(diner, {}), customer)).toBeRefused('online draft ended');
    t.expect(await t.run('set diner lines', byKey(diner, { revision: 3, lines: one }), customer)).toBeRefused('online draft ended');
    t.expect(await t.run('start share payment', byKey(diner, { family: 'card', seenTotal: 2_450 }), customer)).toBeRefused('online draft ended');
    t.expect((await t.show('diner-view', { dinerId: diner.dinerId }))[0]).toMatchObject({ state: 'ended', endedBecause: 'by host' });
    t.expect((await t.show('online-orders', { draftId: diner.draftId }))[0]).toMatchObject({ state: 'ended', endedBecause: 'by host' });
    t.expect((await openDraftsOf(t)).some((draft) => draft.draftId === diner.draftId)).toBe(false);
  }),

  check('an item marked sold out at the outlet is refused in a bowl, and a tap on it is recorded once per draft; an item on sale is no tap', { writes: true }, async (t) => {
    const { outletId, menu: on } = await anOrderingOutlet(t);
    const diner = await aDraft(t, outletId);
    const site = t.alongside(menu);
    t.expect(await t.run('tap sold-out menu item', byKey(diner, { itemId: on.ingredientItem }), customer)).toBeRefused('not sold out');
    payloadOf(await site.run(MarkItemSoldOut.kind, { outletId, itemId: on.ingredientItem }), ItemMarkedSoldOut.kind);
    t.expect(payloadOf(await t.run('tap sold-out menu item', byKey(diner, { itemId: on.ingredientItem }), customer), 'sold-out menu item tapped')).toMatchObject({ draftId: diner.draftId, dinerId: diner.dinerId, itemId: on.ingredientItem });
    t.expect(kindsOf(await t.run('tap sold-out menu item', byKey(diner, { itemId: on.ingredientItem }), customer))).toEqual([]);
    t.expect(await t.run('tap sold-out menu item', byKey(diner, { itemId: on.drinkItem }), customer)).toBeRefused('not sold out');
    t.expect(await t.run('tap sold-out menu item', byKey({ code: '0000000000' }, { itemId: on.ingredientItem }), customer)).toBeRefused('unknown diner');
    const bowl = bowlAndTea(on, { bowl: lineIdOf(t, 1), tea: lineIdOf(t, 2) }, 6);
    t.expect(await t.run('set diner lines', byKey(diner, { revision: 1, lines: bowl }), customer)).toBeRefused('sold out');
    t.expect((await t.show('diner-view', { dinerId: diner.dinerId }))[0]).toMatchObject({ soldOutTaps: [on.ingredientItem], revision: 0 });

    payloadOf(await site.run(MarkItemAvailable.kind, { outletId, itemId: on.ingredientItem }), ItemMarkedAvailable.kind);
    t.expect(kindsOf(await t.run('set diner lines', byKey(diner, { revision: 1, lines: bowl }), customer))).toEqual(['diner lines set']);
    t.expect(kindsOf(await t.run('end online draft', byKey(diner, {}), customer))).toEqual(['online draft ended']);
    t.expect(await t.run('tap sold-out menu item', byKey(diner, { itemId: on.ingredientItem }), customer)).toBeRefused('online draft ended');
  }),

  check("the minute's clock leaves a draft touched just now open, and an outlet that stops taking pickup refuses a new pickup order", { writes: true, schedules: true }, async (t) => {
    const { outletId } = await anOrderingOutlet(t);
    const diner = await aDraft(t, outletId);
    await t.tick('advance-online-drafts');
    t.expect(kindsOf(await t.run('advance online drafts', {}, { kind: 'system', process: 'advance online drafts' }))).toEqual([]);
    t.expect((await t.show('diner-view', { dinerId: diner.dinerId }))[0]).toMatchObject({ state: 'open', endedBecause: null });
    t.expect((await openDraftsOf(t)).some((draft) => draft.draftId === diner.draftId)).toBe(true);

    t.expect(kindsOf(await t.run('set ordering site settings', { outletId, settings: { ...openSettings(), pickup: false } }))).toEqual(['ordering site settings set']);
    t.expect(await t.run('start online draft', { outletId, fulfilment: 'pickup', when: { kind: 'asap' }, displayName: 'Aisha', entry: null } as never, customer)).toBeRefused('outlet not taking pickup');
    t.expect(await t.run('start online draft', { outletId, fulfilment: 'delivery', when: { kind: 'asap' }, displayName: 'Aisha', entry: null } as never, customer)).toBeRefused('outlet not taking delivery');
    t.expect(kindsOf(await t.run('set ordering site settings', { outletId, settings: { ...openSettings(), open: false } }))).toEqual(['ordering site settings set']);
    t.expect(await t.run('start online draft', { outletId, fulfilment: 'pickup', when: { kind: 'asap' }, displayName: 'Aisha', entry: null } as never, customer)).toBeRefused('ordering closed');
    t.expect(await t.run('start share payment', byKey(diner, { family: 'card', seenTotal: 0 }), customer)).toBeRefused('ordering closed');
  }),
]);
