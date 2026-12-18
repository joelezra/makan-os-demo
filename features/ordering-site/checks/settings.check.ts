import { defineChecks, kindsOf, payloadOf } from '@makan/cli/kit';
import { SetMinimumWeight, feature as bill } from '../../bill-and-receipt/domain/index.ts';
import { anOutlet } from '../../organisation/checks/index.ts';
import { feature as organisation } from '../../organisation/domain/index.ts';
import { feature } from '../domain/index.ts';

/** The ordering site's settings: the manager's as a whole, and the owner's money settings, which delivery waits on. */
export const settingsChecks = defineChecks(feature, (check) => [
  check("a manager's settings are the outlet's settings as a whole, and the site reads them", { writes: true }, async (t) => {
    const outletId = await anOutlet(t.alongside(organisation));
    const settings = { open: true, pickup: true, delivery: false, groupOrders: false, payWindowMinutes: 10, lateShareMinutes: 5, cutOffMinutes: null, pickupSlots: { from: '11:00', until: '14:30', slotMinutes: 15, leadMinutes: 20, ordersPerSlot: 12 } };
    const set = await t.run('set ordering site settings', { outletId, settings });
    t.expect(payloadOf(set, 'ordering site settings set')['settings']).toEqual(settings);
    const [row] = await t.show('ordering-site-settings', { outletId });
    t.expect(row).toMatchObject({ outletId, settings });
  }),

  check("the owner's money settings are set as a whole and read by the site; delivery is refused until its fee, minimum and area are set", { writes: true }, async (t) => {
    const outletId = await anOutlet(t.alongside(organisation));
    const settings = { open: true, pickup: true, delivery: true, groupOrders: false, payWindowMinutes: 10, lateShareMinutes: 5, cutOffMinutes: null, pickupSlots: null };
    t.expect(await t.run('set ordering site settings', { outletId, settings })).toBeRefused('delivery not set up');
    const money = { deliveryFee: 500, deliveryMinimum: 3_000, deliveryArea: ['50450', '50088'], minimumShare: null };
    t.expect(await t.run('set ordering site money settings', { outletId: '01a20000-0000-7000-8000-0000000e0e96', money })).toBeRefused('unknown outlet');
    t.expect(await t.run('set ordering site money settings', { outletId, money: { ...money, deliveryArea: [] } })).toMatchObject({ outcome: 'accepted' });
    t.expect(await t.run('set ordering site settings', { outletId, settings })).toBeRefused('delivery not set up');
    t.expect(payloadOf(await t.run('set ordering site money settings', { outletId, money }), 'ordering site money settings set')['money']).toEqual(money);
    t.expect(kindsOf(await t.run('set ordering site money settings', { outletId, money }))).toEqual([]);
    t.expect(kindsOf(await t.run('set ordering site settings', { outletId, settings }))).toEqual(['ordering site settings set']);
    t.expect(kindsOf(await t.run('set ordering site settings', { outletId, settings }))).toEqual([]);
    t.expect((await t.show('ordering-site-settings', { outletId }))[0]).toEqual({ outletId, settings, money, minimumGrams: null, deliveryTargetMinutes: null });
  }),

  check("the site reads each outlet's own lightest bowl, the minimum the server checks a bowl against", { writes: true }, async (t) => {
    const outletId = await anOutlet(t.alongside(organisation));
    const settings = { open: true, pickup: true, delivery: false, groupOrders: false, payWindowMinutes: 10, lateShareMinutes: 5, cutOffMinutes: null, pickupSlots: null };
    await t.run('set ordering site settings', { outletId, settings });
    t.expect((await t.show('ordering-site-settings', { outletId }))[0]).toMatchObject({ outletId, minimumGrams: null });
    t.expect((await t.alongside(bill).run(SetMinimumWeight.kind, { outletId, grams: 300 })).outcome).toBe('accepted');
    t.expect((await t.show('ordering-site-settings', { outletId }))[0]).toMatchObject({ outletId, settings, minimumGrams: 300 });
  }),

  check("a manager's delivery target is the outlet's from then on, with the one it replaced; the same minutes again change nothing", { writes: true }, async (t) => {
    const outletId = await anOutlet(t.alongside(organisation));
    t.expect(await t.run('set delivery target', { outletId: '01a20000-0000-7000-8000-0000000e0e96', minutes: 25 })).toBeRefused('unknown outlet');
    t.expect(payloadOf(await t.run('set delivery target', { outletId, minutes: 25 }), 'delivery target set')).toEqual({ minutes: 25, was: null });
    t.expect(kindsOf(await t.run('set delivery target', { outletId, minutes: 25 }))).toEqual([]);
    t.expect(payloadOf(await t.run('set delivery target', { outletId, minutes: 30 }), 'delivery target set')).toEqual({ minutes: 30, was: 25 });
    t.expect((await t.show('ordering-site-settings', { outletId }))[0]).toMatchObject({ outletId, deliveryTargetMinutes: 30 });
  }),
]);
