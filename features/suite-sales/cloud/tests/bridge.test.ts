import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { Actor, BusinessDay, CommandId, EventId, FIRST_SERIES, GroupId, Instant, RecordId, Sequence, StationId, stationStream, type AnyCommandKind, type OutletId } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { numberedId, ownedGroup, uploadAsStation, type SignedInAccount } from '@makan/cloud/testing';
import { BillIssued, DraftStarted, RecordRefund } from '../../../bill-and-receipt/domain/index.ts';
import { BusinessDayClosed, BusinessDayOpened, BusinessDayReopened } from '../../../business-day/domain/index.ts';
import { SetMenuItem } from '../../../menu-item-list/domain/index.ts';
import { BindStation, BrandSet, SetBrand, SetLegalEntity, SetOutlet, SetOutletLegalEntity } from '../../../organisation/domain/index.ts';
import { recordOutletSales } from '../../domain/index.ts';
import { AddOutletStockLocation, AddStockItem, OutletSalesRecorded, RecordOpeningBalance, SetRecipe, feature as wms, soldQuantities, stockOnHand } from '../../../wms/domain/index.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000d5001');
const PASSWORD = 'a password long enough for staff';
const DAY = '2026-11-18';
const day = BusinessDay.parse({ date: DAY, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 });

let now = Instant.parse('2026-11-17T01:00:00.000Z');
let cloud: Cloud;
let owner: SignedInAccount;
let outletId: OutletId;
let brandId: string;
let legalEntityId: string;
let baseId: string;
let teaId: string;
let pasteId: string;
let stockLocationId: string;
const sequences = new Map<string, number>();
let uploads = 0;

async function run(command: AnyCommandKind, body: object): Promise<Record<string, unknown>> {
  const answer = await cloud.runtime.execute(groupId, owner.actor, { kind: command.kind, body });
  if (answer.outcome !== 'accepted') throw new Error(`${command.kind} was answered ${JSON.stringify(answer)}`);
  return z.record(z.string(), z.unknown()).parse(answer.events[0]?.payload);
}

async function upload(station: string, kind: { readonly kind: string; readonly kindVersion: number; readonly payload: z.ZodType }, payload: object, at: string, extra: object = {}): Promise<void> {
  const stationId = StationId.parse(station);
  const sequence = (sequences.get(station) ?? 0) + 1;
  sequences.set(station, sequence);
  uploads += 1;
  now = Instant.parse(at);
  const streamId = stationStream(stationId, FIRST_SERIES);
  const answer = await uploadAsStation(cloud, groupId, `suite-sales-bridge-${station}-token-0000`, {
    streamId,
    senderClock: now,
    events: [
      {
        ...extra,
        kind: kind.kind,
        kindVersion: kind.kindVersion,
        payload: kind.payload.parse(payload),
        eventId: EventId.parse(numberedId(100 + uploads)),
        streamId,
        sequence: Sequence.parse(sequence),
        commandId: CommandId.parse(numberedId(200 + uploads)),
        groupId,
        outletId,
        businessDay: day,
        stationId,
        actor: Actor.parse({ kind: 'device', stationId }),
        eventTime: now,
        trading: { mode: 'live' },
      },
    ],
  });
  expect(answer.status, await answer.clone().text()).toBe(200);
  await cloud.dispatcher.runOnce(groupId);
}

const priced = { menuAmount: 0, discountedValue: 0, taxRateBp: 0, tax: 0 };
const weighed = (n: number, netGrams: number) => ({ lineId: numberedId(n), itemId: baseId, name: 'Signature mala', quantity: { kind: 'weighed', netGrams, senPer100g: 700 }, ...priced });
const counted = (n: number, itemId: string, name: string, unitPrice: number) => ({ lineId: numberedId(n), itemId, name, quantity: { kind: 'count', count: 1, unitPrice }, ...priced });
const paid = (n: number, itemId: string, name: string, sen: number) => ({ lineId: numberedId(n), itemId, name, quantity: { kind: 'count', count: 1, unitPrice: sen }, menuAmount: sen, discountedValue: sen, taxRateBp: 0, tax: 0 });

async function billSold(station: string, n: number, lines: readonly object[], at: string, collected = 0): Promise<void> {
  await upload(station, DraftStarted, { draftId: numberedId(40 + n), subtotal: 0 }, at, { moneyRulesVersion: 1 });
  const bill = {
    billId: numberedId(30 + n),
    draftId: numberedId(40 + n),
    receipt: { number: `A-20261118-000${String(n)}`, stationId: station, businessDate: DAY, counter: n },
    service: { buzzer: 12, clips: [], dining: 'dine in' },
    lines,
    discounts: [],
    totals: { menuAmount: collected, discounts: 0, netSales: collected, tax: 0, totalSales: collected, rounding: 0, collected },
    tenders: { cashback: null, rail: { attemptId: numberedId(50 + n), paidBy: 'card', amount: collected } },
    steps: { startedAt: at, paymentStartedAt: at, paymentConfirmedAt: at },
  };
  const snapshot = { legalEntityId, legalEntityName: 'KM Demo Sdn. Bhd.', ssmNumber: '202601000123', oldSsmNumber: null, tin: 'C1000000000', sstRegistration: null, brandId, outletId };
  await upload(station, BillIssued, bill, at, { snapshot, moneyRulesVersion: 1 });
}

const managerId = () => (owner.actor.kind === 'staff' ? owner.actor.staffId : null);

const opens = (station: string) =>
  upload(station, BusinessDayOpened, { businessDay: DAY, reportingHour: 0, endsAt: '2026-11-19T00:00:00.000+08:00', hours: null, previous: null }, '2026-11-18T09:00:00.000+08:00');

const reopens = (station: string, n: number, at: string) =>
  upload(station, BusinessDayReopened, { businessDay: DAY, order: numberedId(60 + n), manager: managerId(), orderedAt: at, orderSequence: n, reason: 'One more table' }, at);

const closes = (station: string, n: number, at: string) =>
  upload(station, BusinessDayClosed, { businessDay: DAY, by: 'manager', order: numberedId(60 + n), manager: managerId(), reason: 'Done for the night', orderedAt: at, orderSequence: n, effectiveAt: at }, at);

const recorded = async () => (await cloud.store.readStream(groupId, 0, 1000)).filter((event) => event.kind === OutletSalesRecorded.kind);

async function rows(projection: { readonly name: string }): Promise<readonly Record<string, unknown>[]> {
  const answer = await cloud.runtime.query(groupId, owner.actor, wms.name, projection.name, { stockLocationId });
  if (answer.outcome !== 'rows') throw new Error(`${projection.name} was answered ${JSON.stringify(answer)}`);
  return answer.rows as readonly Record<string, unknown>[];
}

const pasteLeft = async () => z.object({ items: z.record(z.string(), z.object({ baseUnits: z.number() })) }).parse((await rows(stockOnHand))[0]).items[pasteId]?.baseUnits;

beforeEach(async () => {
  now = Instant.parse('2026-11-17T01:00:00.000Z');
  sequences.clear();
  uploads = 0;
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('suite-sales-bridge-test-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 }, clock: () => now });
  ({ owner, outletIds: [outletId] } = await ownedGroup(cloud, { groupId, owner: { email: 'owner@kampongmala.example', password: PASSWORD }, brand: 'KampongMala', outlets: ['TRX'], commands: { setBrand: SetBrand, setOutlet: SetOutlet } }));
  brandId = z.object({ brandId: RecordId }).parse((await cloud.store.readStream(groupId, 0, 50)).find((event) => event.kind === BrandSet.kind)?.payload).brandId;
  ({ legalEntityId } = z.object({ legalEntityId: RecordId }).parse(
    await run(SetLegalEntity, { registeredName: 'KM Demo Sdn. Bhd.', ssmNumber: '202601000123', oldSsmNumber: null, tin: 'C1000000000', sst: null, msicCode: '56101', businessActivity: 'Restaurant', address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' }, contactNumber: '+60123450100' }),
  ));
  await run(SetOutletLegalEntity, { outletId, legalEntityId });
  for (const station of ['u1', 'u2']) await run(BindStation, { stationId: station, outletId, name: station, role: 'unattended', stationCode: station === 'u1' ? 'A' : 'B', token: `suite-sales-bridge-${station}-token-0000` });
  ({ itemId: baseId } = z.object({ itemId: RecordId }).parse(await run(SetMenuItem, { name: 'Signature mala' })));
  ({ itemId: teaId } = z.object({ itemId: RecordId }).parse(await run(SetMenuItem, { name: 'Iced lemon tea' })));
  ({ stockLocationId } = z.object({ stockLocationId: RecordId }).parse(await run(AddOutletStockLocation, { outletId, name: 'KM TRX', address: 'TRX, Kuala Lumpur' })));
  ({ stockItemId: pasteId } = z.object({ stockItemId: RecordId }).parse(await run(AddStockItem, { code: 'MP1', name: 'Mala paste', baseUnit: 'gram', category: 'other' })));
  await run(RecordOpeningBalance, { stockLocationId, lines: [{ stockItemId: pasteId, baseUnits: 10_000, costSen: 50_000 }] });
  await run(SetRecipe, { menuItemId: baseId, startsOn: DAY, perGramsSold: 100, lines: [{ stockItemId: pasteId, baseUnits: 10 }] });
});
afterEach(async () => {
  await cloud.close();
});

describe(`${recordOutletSales.name} end to end: a live outlet's kiosks upload their bills and closes through the ingest route, and the dispatcher runs after each`, () => {
  it("records the outlet's day once however many stations close it, and a reopen, a sale and a close replace it", async () => {
    await opens('u1');
    await opens('u2');
    await billSold('u1', 1, [weighed(70, 486), counted(71, baseId, 'Signature mala', 200), counted(72, teaId, 'Iced lemon tea', 350)], '2026-11-18T12:05:00.000+08:00');
    await closes('u1', 1, '2026-11-18T22:00:00.000+08:00');
    expect(await recorded()).toHaveLength(1);
    expect((await rows(soldQuantities))[0]).toMatchObject({ day: DAY, sourceSystem: null, sold: [{ menuItemId: baseId, sold: { kind: 'grams', grams: 486 } }, { menuItemId: teaId, sold: { kind: 'count', count: 1 } }] });
    expect(await pasteLeft()).toBe(10_000 - Math.ceil(48.6));

    await closes('u2', 1, '2026-11-18T22:00:05.000+08:00');
    expect(await recorded()).toHaveLength(1);
    expect(await pasteLeft()).toBe(10_000 - Math.ceil(48.6));

    await reopens('u2', 2, '2026-11-18T22:30:00.000+08:00');
    await billSold('u2', 2, [weighed(73, 314), counted(74, baseId, 'Signature mala', 200)], '2026-11-18T22:35:00.000+08:00');
    await closes('u2', 3, '2026-11-18T23:00:00.000+08:00');
    expect(await recorded()).toHaveLength(2);
    expect((await rows(soldQuantities))[0]).toMatchObject({ sold: [{ menuItemId: baseId, sold: { kind: 'grams', grams: 800 } }, { menuItemId: teaId, sold: { kind: 'count', count: 1 } }] });
    expect(await pasteLeft()).toBe(10_000 - 80);
  });

  it('a refund moves no stock: the next close finds the same figures and records nothing new', async () => {
    await opens('u1');
    await opens('u2');
    await billSold('u1', 1, [weighed(70, 486), counted(71, baseId, 'Signature mala', 200), paid(72, teaId, 'Iced lemon tea', 350)], '2026-11-18T12:05:00.000+08:00', 350);
    await closes('u1', 1, '2026-11-18T22:00:00.000+08:00');
    expect(await recorded()).toHaveLength(1);
    expect(await pasteLeft()).toBe(10_000 - Math.ceil(48.6));

    now = Instant.parse('2026-11-18T22:10:00.000+08:00');
    await run(RecordRefund, { outletId, billId: numberedId(31), lines: [{ lineId: numberedId(72), quantity: 1 }], reason: 'Wrong order served', madeAt: { at: 'terminal', terminalInvoice: '000042' } });
    await cloud.dispatcher.runOnce(groupId);
    await closes('u2', 2, '2026-11-18T22:20:00.000+08:00');
    expect(await recorded()).toHaveLength(1);
    expect((await rows(soldQuantities))[0]).toMatchObject({ sold: [{ menuItemId: baseId, sold: { kind: 'grams', grams: 486 } }, { menuItemId: teaId, sold: { kind: 'count', count: 1 } }] });
    expect(await pasteLeft()).toBe(10_000 - Math.ceil(48.6));
  });
});
