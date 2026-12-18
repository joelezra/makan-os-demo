import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { recordIdOf, type CommandId } from '@makan/contracts';
import { given } from '@makan/contracts/testing';
import { OutletSet, feature as org, outlets, stations } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';
import { ids, stockInStream } from './stock-in-fixture.ts';
import { at, transferStream } from './transfer-fixture.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const commandId = '0192a1b2-0000-7000-8000-0000000c0001';
const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const staff = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: '2027-01-13T10:00:00+08:00' };
const brandId = '0192a1b2-0000-7000-8000-00000000b001';
const stationSet = stations.consumes.find((event) => event.kind.startsWith('station'))?.kind ?? '';
const outletLegalEntitySet = outlets.consumes.find((event) => event.kind !== OutletSet.kind)?.kind;

const outletsSet = [
  { kind: OutletSet.kind, payload: { outletId: ids.trxOutlet, brandId, name: 'TRX', reportingHour: 4 } },
  { kind: OutletSet.kind, payload: { outletId: at.pavilionOutlet, brandId, name: 'Pavilion', reportingHour: 4 } },
];
const legalEntities = [ids.trxOutlet, at.pavilionOutlet].map((outletId) => ({ kind: outletLegalEntitySet, payload: { outletId, legalEntityId: ids.entity, from: '2027-01-01' } }));
const setUp = [
  { kind: 'stock location added', payload: { stockLocationId: ids.trx, place: { kind: 'outlet', outletId: ids.trxOutlet }, name: 'KM TRX', address: 'TRX, Kuala Lumpur' } },
  { kind: 'stock location added', payload: { stockLocationId: at.pavilion, place: { kind: 'outlet', outletId: at.pavilionOutlet }, name: 'KM Pavilion', address: 'Pavilion, Kuala Lumpur' } },
  { kind: 'stock item added', payload: { stockItemId: ids.beef, code: '119', name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [{ name: 'carton', baseUnits: 10_000 }], lotTracked: true, sourceIds: {} } },
  { kind: 'stock item added', payload: { stockItemId: ids.drink, code: 'S1', name: 'Canned soya drink', baseUnit: 'piece', category: 'drinks-and-add-ons', packSizes: [{ name: 'carton', baseUnits: 24 }], lotTracked: false, sourceIds: {} } },
  { kind: 'stock item added', payload: { stockItemId: ids.chilli, code: 'C1', name: 'Chilli', baseUnit: 'gram', category: 'other', packSizes: [], lotTracked: false, sourceIds: {} } },
];
const opened = [...outletsSet, ...legalEntities, ...setUp, ...stockInStream];
const ordered = [...opened, ...transferStream.slice(0, 4)];
const inTransit = [...opened, ...transferStream.slice(0, 5)];
const settled = [...opened, ...transferStream];

const when = (events: readonly object[], kind: string, body: object) => given(feature, groupId, org).events(events as never).when({ kind, body, commandId }, staff);
const decide = (events: readonly object[], kind: string, body: object) => when(events, kind, body).decision;
const refusal = (events: readonly object[], kind: string, body: object) => {
  const decision = decide(events, kind, body);
  return decision.outcome === 'refused' ? decision.refusal : 'accepted';
};
const payloadOf = (events: readonly object[], kind: string, body: object) => {
  const decision = decide(events, kind, body);
  if (decision.outcome !== 'accepted') throw new Error(`refused: ${decision.refusal}`);
  return decision.events.map((event) => ({ kind: event.kind, payload: event.payload }));
};

const order = (lines: readonly object[], extra: object = {}) => ({ stockLocationId: at.pavilion, fromStockLocationId: ids.trx, lines, ...extra });
const send = (lines: readonly object[], extra: object = {}) => ({ stockLocationId: ids.trx, toStockLocationId: at.pavilion, lines, ...extra });
const receive = (lines: readonly object[], extra: object = {}) => ({ stockLocationId: at.pavilion, transferId: at.short, lines, ...extra });

describe('wms outlet orders and transfers', () => {
  it("places an outlet order with each line's base unit and pack as they stand, and refuses each rule in the manifest's order", () => {
    expect(payloadOf(opened, 'place outlet order', order([{ stockItemId: ids.beef, baseUnits: 10_000 }, { stockItemId: ids.drink, baseUnits: 48, pack: { name: 'CARTON', count: 2 } }]))).toEqual([
      {
        kind: 'outlet order placed',
        payload: {
          outletOrderId: recordIdOf(commandId as CommandId),
          stockLocationId: at.pavilion,
          outletId: at.pavilionOutlet,
          trading: 'live',
          fromStockLocationId: ids.trx,
          lines: [
            { lineNumber: 1, stockItemId: ids.beef, baseUnits: 10_000, baseUnit: 'gram', keyed: null },
            { lineNumber: 2, stockItemId: ids.drink, baseUnits: 48, baseUnit: 'piece', keyed: { pack: 'carton', perPack: 24, count: 2 } },
          ],
        },
      },
    ]);
    expect(refusal(opened, 'place outlet order', order([{ stockItemId: ids.beef, baseUnits: 0 }], { stockLocationId: nowhere }))).toBe('unknown stock location');
    expect(refusal(opened, 'place outlet order', order([{ stockItemId: nowhere, baseUnits: 0 }], { fromStockLocationId: at.pavilion }))).toBe('same stock location');
    expect(refusal(opened, 'place outlet order', order([{ stockItemId: ids.beef, baseUnits: 0 }, { stockItemId: nowhere, baseUnits: 1 }]))).toBe('unknown stock item');
    expect(refusal(opened, 'place outlet order', order([{ stockItemId: ids.beef, baseUnits: 1, pack: { name: 'tray', count: 1 } }, { stockItemId: ids.drink, baseUnits: 24, pack: { name: 'carton', count: 0 } }]))).toBe('quantity of zero');
    expect(when(opened, 'place outlet order', order([{ stockItemId: ids.beef, baseUnits: 1, pack: { name: 'tray', count: 1 } }]))).toRefuse('unknown pack', { stockItemId: ids.beef, pack: 'tray' });
  });

  it('withdraws an outlet order no transfer answers; one sent or withdrawn is refused', () => {
    expect(payloadOf(ordered, 'withdraw outlet order', { outletOrderId: at.firstOrder, reason: 'Ordered twice' })).toEqual([{ kind: 'outlet order withdrawn', payload: { outletOrderId: at.firstOrder, reason: 'Ordered twice' } }]);
    expect(refusal(ordered, 'withdraw outlet order', { outletOrderId: nowhere, reason: 'Ordered twice' })).toBe('unknown outlet order');
    expect(refusal(ordered, 'withdraw outlet order', { outletOrderId: at.thirdOrder, reason: 'Ordered twice' })).toBe('outlet order withdrawn');
    expect(refusal(inTransit, 'withdraw outlet order', { outletOrderId: at.firstOrder, reason: 'Ordered twice' })).toBe('outlet order already sent');
    expect(refusal(settled, 'withdraw outlet order', { outletOrderId: at.firstOrder, reason: 'Ordered twice' })).toBe('outlet order already sent');
  });

  it("sends a transfer at the sender's weighted average, two lines of one item splitting its cost to the sen, stamped with the sender's outlet and legal entity", () => {
    const sent = payloadOf(ordered, 'send transfer', send([{ stockItemId: ids.beef, baseUnits: 4_000, outletOrderLineNumber: 1 }, { stockItemId: ids.beef, baseUnits: 6_000, outletOrderLineNumber: 1 }, { stockItemId: ids.drink, baseUnits: 24, pack: { name: 'carton', count: 1 }, outletOrderLineNumber: 2 }], { outletOrderId: at.firstOrder }));
    expect(sent).toEqual([
      {
        kind: 'transfer sent',
        payload: {
          movementId: recordIdOf(commandId as CommandId),
          stockLocationId: ids.trx,
          outletId: ids.trxOutlet,
          trading: 'live',
          legalEntityId: ids.entity,
          day: '2027-01-13',
          proof: [],
          suggestionId: null,
          receivedAt: null,
          transferId: recordIdOf(commandId as CommandId, 1),
          toStockLocationId: at.pavilion,
          outletOrderId: at.firstOrder,
          lines: [
            { lineNumber: 1, stockItemId: ids.beef, baseUnits: 4_000, baseUnit: 'gram', costSen: 12_200, keyed: null, outletOrderLineNumber: 1 },
            { lineNumber: 2, stockItemId: ids.beef, baseUnits: 6_000, baseUnit: 'gram', costSen: 18_300, keyed: null, outletOrderLineNumber: 1 },
            { lineNumber: 3, stockItemId: ids.drink, baseUnits: 24, baseUnit: 'piece', costSen: 2_640, keyed: { pack: 'carton', perPack: 24, count: 1 }, outletOrderLineNumber: 2 },
          ],
        },
      },
    ]);
  });

  it("refuses a transfer by the manifest's order: the locations, the order, the day, the lines, then more than on hand", () => {
    const beef = { stockItemId: ids.beef, baseUnits: 10_000 };
    expect(refusal(opened, 'send transfer', send([beef], { toStockLocationId: nowhere }))).toBe('unknown stock location');
    expect(refusal(opened, 'send transfer', send([beef], { toStockLocationId: ids.trx }))).toBe('same stock location');
    expect(refusal(opened, 'send transfer', send([beef], { outletOrderId: nowhere }))).toBe('unknown outlet order');
    expect(refusal(settled, 'send transfer', send([beef], { outletOrderId: at.firstOrder }))).toBe('outlet order already sent');
    expect(refusal(settled, 'send transfer', send([beef], { outletOrderId: at.thirdOrder }))).toBe('outlet order withdrawn');
    expect(refusal(opened, 'send transfer', send([{ ...beef, baseUnits: 0 }], { day: '2027-01-14' }))).toBe('day in the future');
    expect(refusal(opened, 'send transfer', send([beef], { day: '2027-01-10' }))).toBe('day before opening balance');
    expect(refusal(opened, 'send transfer', send([{ ...beef, baseUnits: 90_000 }, { stockItemId: ids.drink, baseUnits: 0 }]))).toBe('quantity of zero');
    expect(when(opened, 'send transfer', send([{ ...beef, baseUnits: 50_000 }, { ...beef, baseUnits: 40_000 }]))).toRefuse('more than on hand', { stockItemId: ids.beef, baseUnits: 40_000, onHand: 30_000 });
  });

  it('refuses a movement at an outlet that trades under no legal entity that day', () => {
    expect(when([...outletsSet, ...setUp, ...stockInStream], 'send transfer', send([{ stockItemId: ids.beef, baseUnits: 1_000 }]))).toRefuse('no legal entity');
  });

  it("withdraws a transfer in transit back onto the sender's stock at the cost it left with; one received or withdrawn is refused", () => {
    const [withdrawn] = payloadOf(inTransit, 'withdraw transfer', { transferId: at.short, reason: 'Sent in error' });
    expect(withdrawn).toMatchObject({
      kind: 'transfer withdrawn',
      payload: {
        movementId: recordIdOf(commandId as CommandId),
        stockLocationId: ids.trx,
        legalEntityId: ids.entity,
        day: '2027-01-13',
        transferId: at.short,
        toStockLocationId: at.pavilion,
        outletOrderId: at.firstOrder,
        reason: 'Sent in error',
        lines: [
          { lineNumber: 1, stockItemId: ids.beef, baseUnits: 10_000, costSen: 30_500, keyed: null, outletOrderLineNumber: 1 },
          { lineNumber: 2, stockItemId: ids.drink, baseUnits: 24, costSen: 2_640, keyed: null, outletOrderLineNumber: 2 },
        ],
      },
    });
    expect(refusal(inTransit, 'withdraw transfer', { transferId: nowhere, reason: 'Sent in error' })).toBe('unknown transfer');
    expect(refusal(settled, 'withdraw transfer', { transferId: at.short, reason: 'Sent in error' })).toBe('transfer already received');
    expect(refusal(settled, 'withdraw transfer', { transferId: at.sentBack, reason: 'Sent in error' })).toBe('transfer withdrawn');
  });

  it("receives a transfer at the cost it left with, a part at that part of its cost, keeping both figures and the discrepancy", () => {
    const [received] = payloadOf(inTransit, 'receive transfer', receive([{ lineNumber: 2, baseUnits: 24, pack: { name: 'carton', count: 1 } }, { lineNumber: 1, baseUnits: 9_500 }]));
    expect(received).toMatchObject({
      kind: 'transfer received',
      payload: {
        stockLocationId: at.pavilion,
        outletId: at.pavilionOutlet,
        legalEntityId: ids.entity,
        fromStockLocationId: ids.trx,
        outletOrderId: at.firstOrder,
        lines: [
          { lineNumber: 1, baseUnitsSent: 10_000, costSenSent: 30_500, baseUnitsReceived: 9_500, costSen: 28_975, keyed: null, discrepancyBaseUnits: -500 },
          { lineNumber: 2, baseUnitsSent: 24, costSenSent: 2_640, baseUnitsReceived: 24, costSen: 2_640, keyed: { pack: 'carton', perPack: 24, count: 1 }, discrepancyBaseUnits: null },
        ],
      },
    });
    const [extra] = payloadOf(inTransit, 'receive transfer', receive([{ lineNumber: 1, baseUnits: 10_500 }, { lineNumber: 2, baseUnits: 0 }]));
    expect(extra).toMatchObject({ payload: { lines: [{ baseUnitsReceived: 10_500, costSen: 30_500, discrepancyBaseUnits: 500 }, { baseUnitsReceived: 0, costSen: 0, keyed: null, discrepancyBaseUnits: -24 }] } });
  });

  it("refuses a receipt by the manifest's order", () => {
    const lines = [{ lineNumber: 1, baseUnits: 10_000 }, { lineNumber: 2, baseUnits: 24 }];
    expect(refusal(inTransit, 'receive transfer', receive(lines, { stockLocationId: nowhere }))).toBe('unknown stock location');
    expect(refusal(inTransit, 'receive transfer', receive(lines, { transferId: nowhere }))).toBe('unknown transfer');
    expect(refusal(settled, 'receive transfer', receive(lines))).toBe('transfer already received');
    expect(refusal(settled, 'receive transfer', receive(lines, { transferId: at.sentBack }))).toBe('transfer withdrawn');
    expect(refusal(inTransit, 'receive transfer', receive(lines, { stockLocationId: ids.trx }))).toBe('not the receiving stock location');
    expect(refusal(inTransit, 'receive transfer', receive(lines, { day: '2027-01-14' }))).toBe('day in the future');
    expect(refusal(inTransit, 'receive transfer', receive([{ lineNumber: 1, baseUnits: 10_000, pack: { name: 'tray', count: 1 } }, { lineNumber: 2, baseUnits: 24, pack: { name: 'carton', count: 0 } }]))).toBe('quantity of zero');
    expect(when(inTransit, 'receive transfer', receive([{ lineNumber: 1, baseUnits: 10_000, pack: { name: 'tray', count: 1 } }, { lineNumber: 2, baseUnits: 24 }]))).toRefuse('unknown pack', { stockItemId: ids.beef, pack: 'tray' });
  });
  it('takes a stock station at its own stock location only: elsewhere is refused `another stock location`', () => {
    const stockPhone = 'stock-pavilion';
    const phoneAtPavilion = [...inTransit, { kind: stationSet, payload: { stationId: stockPhone, stockLocationId: at.pavilion, name: 'Pavilion stock phone', role: 'stock', stationCode: 'SP' } }];
    const phone = { actor: { kind: 'device', stationId: stockPhone }, at: staff.at };
    const byPhone = (events: readonly object[], kind: string, body: object) => given(feature, groupId, org).events(events as never).when({ kind, body, commandId }, phone).decision;
    const lines = [{ lineNumber: 1, baseUnits: 10_000 }, { lineNumber: 2, baseUnits: 24 }];
    expect(byPhone(phoneAtPavilion, 'receive transfer', receive(lines)).outcome).toBe('accepted');
    expect(byPhone(phoneAtPavilion, 'send transfer', send([{ stockItemId: ids.beef, baseUnits: 1_000 }]))).toMatchObject({ outcome: 'refused', refusal: 'another stock location' });
    expect(byPhone(inTransit, 'receive transfer', receive(lines))).toMatchObject({ outcome: 'refused', refusal: 'another stock location' });
  });
  it("keeps how far a stock phone's record was made from its stock location's map point, flags it at 300 m until the owner sets the check, counts a reading over 2 minutes old as away, and refuses it only when the owner chose to", () => {
    const stockPhone = 'stock-pavilion';
    const phone = { actor: { kind: 'device', stationId: stockPhone }, at: staff.at };
    const byPhone = (events: readonly object[], body: object) => given(feature, groupId, org).events(events as never).when({ kind: 'receive transfer', body, commandId }, phone).decision;
    const lines = [{ lineNumber: 1, baseUnits: 10_000 }, { lineNumber: 2, baseUnits: 24 }];
    const bay = { latitude: 3.149, longitude: 101.7134 };
    const nearBy = { latitude: 3.1493, longitude: 101.7134, accuracyMetres: 10, readAt: '2027-01-13T09:59:30+08:00' };
    const acrossTown = { latitude: 3.142, longitude: 101.7187, accuracyMetres: 20, readAt: '2027-01-13T09:59:30+08:00' };
    const phoneAtPavilion = [...inTransit, { kind: stationSet, payload: { stationId: stockPhone, stockLocationId: at.pavilion, name: 'Pavilion stock phone', role: 'stock', stationCode: 'SP' } }];
    const mapped = [...phoneAtPavilion, { kind: 'stock location map point set', payload: { stockLocationId: at.pavilion, mapPoint: bay, was: null } }];
    const refusing = [...mapped, { kind: 'stock station location check set', payload: { whenAway: 'refuse', withinMetres: 300, was: { whenAway: 'flag', withinMetres: 300 } } }];
    const readingOf = (decision: ReturnType<typeof byPhone>) => (decision.outcome === 'accepted' ? decision.events.find((event) => event.kind === 'gps reading recorded')?.payload : decision.refusal);

    const unmapped = readingOf(byPhone(phoneAtPavilion, receive(lines, { gpsReading: acrossTown })));
    expect(unmapped).toMatchObject({ distanceMetres: null, accuracyMetres: 20, away: false });
    expect(unmapped).not.toHaveProperty('latitude');
    expect(readingOf(byPhone(mapped, receive(lines, { gpsReading: nearBy })))).toMatchObject({ movementId: recordIdOf(commandId as CommandId), stockLocationId: at.pavilion, stationId: stockPhone, distanceMetres: 33, away: false });
    const flagged = byPhone(mapped, receive(lines, { gpsReading: acrossTown }));
    expect(flagged.outcome === 'accepted' ? flagged.events.map((event) => event.kind) : flagged.refusal).toEqual(['transfer received', 'gps reading recorded']);
    expect(readingOf(flagged)).toMatchObject({ distanceMetres: 976, away: true });
    expect(readingOf(byPhone(mapped, receive(lines)))).toMatchObject({ distanceMetres: null, readAt: null, away: false });
    const roughNearBy = { ...nearBy, accuracyMetres: 3000 };
    expect(readingOf(byPhone(mapped, receive(lines, { gpsReading: roughNearBy })))).toMatchObject({ distanceMetres: 33, accuracyMetres: 3000, away: true });
    const twoMinutesOld = { ...nearBy, readAt: '2027-01-13T09:58:00+08:00' };
    const staleNearBy = { ...nearBy, readAt: '2027-01-13T09:57:59+08:00' };
    expect(readingOf(byPhone(mapped, receive(lines, { gpsReading: twoMinutesOld })))).toMatchObject({ distanceMetres: 33, away: false });
    expect(readingOf(byPhone(mapped, receive(lines, { gpsReading: staleNearBy })))).toMatchObject({ distanceMetres: 33, readAt: staleNearBy.readAt, away: true });

    expect(readingOf(byPhone(refusing, receive(lines, { gpsReading: nearBy })))).toMatchObject({ away: false });
    expect(byPhone(refusing, receive(lines, { gpsReading: acrossTown }))).toMatchObject({ outcome: 'refused', refusal: 'away from stock location' });
    expect(byPhone(refusing, receive(lines, { gpsReading: roughNearBy }))).toMatchObject({ outcome: 'refused', refusal: 'away from stock location', detail: { distanceMetres: 33, accuracyMetres: 3000, withinMetres: 300 } });
    expect(byPhone(refusing, receive(lines, { gpsReading: staleNearBy }))).toMatchObject({ outcome: 'refused', refusal: 'away from stock location', detail: { distanceMetres: 33, readingAgeSeconds: 121, mostReadingAgeSeconds: 120 } });
    expect(byPhone(refusing, receive(lines))).toMatchObject({ outcome: 'refused', refusal: 'no gps reading' });
    const staffDecision = decide(refusing, 'receive transfer', receive(lines));
    expect(staffDecision.outcome === 'accepted' ? staffDecision.events.map((event) => event.kind) : staffDecision.refusal).toEqual(['transfer received']);
  });
});
