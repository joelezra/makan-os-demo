import type { StationId } from '@makan/contracts';
import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { DEFAULT_KITCHEN_SETTINGS } from '../domain/values.ts';

const kiosk = { kind: 'device', stationId: 'u1' as StationId } as const;
const kds = { kind: 'device', stationId: 'kds-1' as StationId } as const;
const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const order = '0192a1b2-0000-7000-8000-00000000a012';
const item = '0192a1b2-0000-7000-8000-00000000b001';
const at = '2026-11-18T12:05:00+08:00';
const manager = '0192a1b2-0000-7000-8000-0000000ca5e2';

const anOrder = {
  orderId: order,
  callNumber: 12,
  dining: 'dine in' as const,
  placedAt: at,
  receiptNumber: 41,
  bowls: [{ position: 1, clip: 31, grams: 455, soup: item, spice: null, addOns: [], remarks: [] }],
  snacks: [],
  drinks: [],
};

/**
 * Settings for an outlet the group does not have are refused; every other
 * command is a station's own, so the cloud refuses it as decided at the
 * station. The recipes prove the journeys on the demo shop's stations.
 */
export const kitchenChecks = defineChecks(feature, (check) => [
  check("a manager's kitchen settings, departments, item cooking and priorities for an outlet the group does not have are refused, and they show", { writes: true }, async (t) => {
    t.expect(await t.run('set kitchen settings', { outletId: nowhere, settings: DEFAULT_KITCHEN_SETTINGS })).toMatchObject({ outcome: 'refused', refusal: 'unknown outlet' });
    t.expect(await t.run('set kitchen department', { outletId: nowhere, kitchenDepartment: { department: 'soup', name: 'Soup', cooks: 2, cookSeconds: 240, takesUnnamed: true, dineInTargetMinutes: null, takeawayTargetMinutes: null } })).toMatchObject({ outcome: 'refused', refusal: 'unknown outlet' });
    t.expect(await t.run('set item cooking', { outletId: nowhere, itemId: item, department: 'soup', cookSeconds: null })).toMatchObject({ outcome: 'refused', refusal: 'unknown outlet' });
    t.expect(await t.run('prioritise order', { outletId: nowhere, ticketId: order, reason: 'rider waiting' })).toMatchObject({ outcome: 'refused', refusal: 'unknown outlet' });
    t.expect(await t.run('unprioritise order', { outletId: nowhere, ticketId: order })).toMatchObject({ outcome: 'refused', refusal: 'unknown outlet' });
    t.expect(await t.run('close kitchen alert', { outletId: nowhere, ticketId: order, part: 'bowl', position: 1, outcome: 'refunded' })).toMatchObject({ outcome: 'refused', refusal: 'unknown outlet' });
    t.expect(await t.run('set kds view', { outletId: nowhere, stationId: 'kds-1', view: { show: 'department', department: 'soup' } })).toMatchObject({ outcome: 'refused', refusal: 'unknown outlet' });
    t.expect(Array.isArray(await t.show('kitchen-settings'))).toBe(true);
    t.expect(Array.isArray(await t.show('kds-views'))).toBe(true);
    t.expect(Array.isArray(await t.show('kitchen-departments'))).toBe(true);
    t.expect(Array.isArray(await t.show('item-cooking'))).toBe(true);
  }),

  check("a kitchen command sent to the cloud is refused there: the kiosk and the KDS decide their own", { writes: true }, async (t) => {
    const decidedAtTheStation = { outcome: 'refused', refusal: 'decided at the station' };
    const ticket = { ticketId: order };
    t.expect(await t.run('send order to kitchen', anOrder, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('hand order to paper', { orderId: order }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('end kds outage', { heardAt: at }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('record kitchen slip printed', { orderId: order }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('record kitchen slip not printed', { orderId: order, why: 'paper out' }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('receive kds ticket', { orderId: order, kiosk: 'u1' }, kds)).toEqual(decidedAtTheStation);
    t.expect(await t.run('receive kds ticket', { orderId: order, kiosk: null }, kds)).toEqual(decidedAtTheStation);
    t.expect(await t.run('start kds ticket', ticket, kds)).toEqual(decidedAtTheStation);
    t.expect(await t.run('bump line', { ...ticket, part: 'bowl', position: 1 }, kds)).toEqual(decidedAtTheStation);
    t.expect(await t.run('bump kds ticket', ticket, kds)).toEqual(decidedAtTheStation);
    t.expect(await t.run('end unfinished kds ticket', ticket, kds)).toEqual(decidedAtTheStation);
    t.expect(await t.run('take kitchen setup', { departments: [{ department: 'soup', cooks: 2 }], rule: { pressurePercent: 20, easedPercent: 10, criticalPercent: 40, criticalEasedPercent: 30, pressureHoldMinutes: 3, lateGraceMinutes: 1, pressureMinOpenOrders: 5 } }, kds)).toEqual(decidedAtTheStation);
    t.expect(await t.run('mark item not coming', { ...ticket, part: 'bowl', position: 1, reason: 'out of stock' }, kds)).toEqual(decidedAtTheStation);
    t.expect(await t.run('take peer bump', { ...ticket, part: 'bowl', position: 1, bumpedOn: 'kds-2', bumpedAt: at, notComing: null }, kds)).toEqual(decidedAtTheStation);
    t.expect(await t.run('take peer ready', { ...ticket, readyOn: 'kds-2' }, kds)).toEqual(decidedAtTheStation);
    t.expect(await t.run('take back bump', ticket, kds)).toEqual(decidedAtTheStation);
    t.expect(await t.run('recall kds ticket', ticket, kds)).toEqual(decidedAtTheStation);
    t.expect(await t.run('close restored kds ticket', ticket, kds)).toEqual(decidedAtTheStation);
    t.expect(await t.run('move kds ticket to paper', { orderId: order, kiosk: 'u1' }, kds)).toEqual(decidedAtTheStation);
    t.expect(await t.run('record kitchen pressure', { level: 'under pressure', why: { missPercent: 40, bottleneck: { department: 'soup', waitingCookSeconds: 2_880, cooks: 2 }, overall: { waitingCookSeconds: 2_880, cooks: 5 }, ordersPerMinute: 6, bumpsPerMinute: 0.5 } }, kds)).toEqual(decidedAtTheStation);
    t.expect(await t.run('apply priority', { order: item, ticketId: order, manager, reason: { reason: 'rider waiting', note: null }, orderedAt: at, prioritised: true }, kds)).toEqual(decidedAtTheStation);
    t.expect(await t.run('record station link', { kiosk: 'u1', heard: false, lastHeardAt: at }, kds)).toEqual(decidedAtTheStation);
    t.expect(Array.isArray(await t.show('kds-ticket'))).toBe(true);
    t.expect(Array.isArray(await t.show('kds-board'))).toBe(true);
    t.expect(Array.isArray(await t.show('kitchen-queue'))).toBe(true);
    t.expect(Array.isArray(await t.show('kds-pulse'))).toBe(true);
    t.expect(Array.isArray(await t.show('kitchen-path'))).toBe(true);
    t.expect(Array.isArray(await t.show('orders-due'))).toBe(true);
    t.expect(Array.isArray(await t.show('order-priorities'))).toBe(true);
    t.expect(Array.isArray(await t.show('kds-priorities'))).toBe(true);
    t.expect(Array.isArray(await t.show('kds-online-orders'))).toBe(true);
    t.expect(Array.isArray(await t.show('outlet-kds-views'))).toBe(true);
    t.expect(Array.isArray(await t.show('kds-peer-work'))).toBe(true);
    t.expect(Array.isArray(await t.show('kds-kitchen-setup'))).toBe(true);
    t.expect(Array.isArray(await t.show('kitchen-pressure-business-day'))).toBe(true);
    t.expect(Array.isArray(await t.show('kitchen-orders-business-day'))).toBe(true);
    t.expect(Array.isArray(await t.show('kitchen-times-business-day'))).toBe(true);
    t.expect(Array.isArray(await t.show('kitchen-alerts'))).toBe(true);
    t.expect(Array.isArray(await t.show('unattended-station-kitchen-alerts'))).toBe(true);
  }),
]);
