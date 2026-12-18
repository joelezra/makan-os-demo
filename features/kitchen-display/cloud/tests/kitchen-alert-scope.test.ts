import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { Actor, BusinessDay, CommandId, EventId, GroupId, Instant, RecordId, Sequence, StationId, FIRST_SERIES, stationStream, type OutletId } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { numberedId, ownedGroup, signedIn, uploadAsStation, type SignedInAccount } from '@makan/cloud/testing';
import { BindStation, SetBrand, SetOutlet } from '../../../organisation/domain/index.ts';
import { feature, kitchenAlerts } from '../../domain/index.ts';

/**
 * V9 (VISION.md): a manager sees their own outlet, the owner every outlet.
 * Each of two outlets has one kitchen alert (a cook marked an item Can't make
 * it, `kds item not coming`, uploaded by the outlet's KDS through the cloud's
 * ingest route with its binding token), read through the cloud's local HTTP
 * query route as the command center reads it: the manager of outlet A reads
 * A's alert and never B's, not even with a query naming B, which is answered
 * with no rows rather than refused; the owner reads both, and B's alone with
 * that query. Patterned on features/staff/cloud/tests/staff-roles.test.ts.
 * Every value is synthetic.
 */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c9001');
const PASSWORD = 'a password long enough for staff';
const AT = '2026-11-18T04:06:00.000Z';
const day = BusinessDay.parse({ date: '2026-11-18', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 });
const ticketA = RecordId.parse(numberedId(11));
const ticketB = RecordId.parse(numberedId(12));
const notComing = feature.events['kds item not coming'];

let cloud: Cloud;
let owner: SignedInAccount;
let manager: SignedInAccount;
let outletA: OutletId;
let outletB: OutletId;

const read = (account: SignedInAccount, query = '') => cloud.app.request(`/api/g/${groupId}/${feature.name}/show/${kitchenAlerts.name}${query}`, { headers: account.headers });
const Rows = z.object({ result: z.object({ outcome: z.literal('rows'), rows: z.array(kitchenAlerts.row) }) });
/** The `[outlet, order]` of each row a read answered 200 with: a refusal, a routing error or a server error fails the test. */
async function alertsOf(answer: Response): Promise<[string, string][]> {
  expect(answer.status).toBe(200);
  return Rows.parse(await answer.json()).result.rows.map((row) => [row.outletId, row.ticketId]);
}

/** The KDS of an outlet, bound with its token, uploads its one `kds item not coming` through the cloud's ingest route. */
async function alertAt(outletId: OutletId, station: string, ticketId: RecordId, n: number): Promise<void> {
  const stationId = StationId.parse(station);
  const token = `kitchen-alert-scope-${station}-token-0000`;
  const bound = await cloud.runtime.execute(groupId, owner.actor, { kind: BindStation.kind, body: { stationId, outletId, name: `KDS ${station}`, role: 'kds', token } });
  if (bound.outcome !== 'accepted') throw new Error(`binding ${station} was answered ${JSON.stringify(bound)}`);
  const upload = await uploadAsStation(cloud, groupId, token, {
    streamId: stationStream(stationId, FIRST_SERIES),
    senderClock: Instant.parse(AT),
    events: [
      {
        kind: notComing.kind,
        kindVersion: notComing.kindVersion,
        payload: notComing.payload.parse({ ticketId, callNumber: 12, unit: { part: 'bowl', position: 2 }, item: RecordId.parse(numberedId(50 + n)), why: { reason: 'out of stock', note: null } }),
        eventId: EventId.parse(numberedId(100 + n)),
        streamId: stationStream(stationId, FIRST_SERIES),
        sequence: Sequence.parse(1),
        commandId: CommandId.parse(numberedId(150 + n)),
        groupId,
        outletId,
        businessDay: day,
        stationId,
        actor: Actor.parse({ kind: 'device', stationId }),
        eventTime: Instant.parse(AT),
        trading: { mode: 'live' },
      },
    ],
  });
  expect({ status: upload.status, ack: await upload.json() }).toEqual({ status: 200, ack: { cursor: 1, serverClock: AT, storeRestoreNumber: 0 } });
}

beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('kitchen-alert-scope-test-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 }, clock: () => Instant.parse(AT) });
  ({ owner, outletIds: [outletA, outletB] } = await ownedGroup(cloud, { groupId, owner: { email: 'owner@kampongmala.example', password: PASSWORD }, brand: 'KampongMala', outlets: ['Outlet A', 'Outlet B'], commands: { setBrand: SetBrand, setOutlet: SetOutlet } }));
  manager = await signedIn(cloud, { email: 'manager-a@kampongmala.example', password: PASSWORD, groupId, role: 'outlet-manager', outletIds: [outletA], by: owner.actor });
  await alertAt(outletA, 'kds-a', ticketA, 1);
  await alertAt(outletB, 'kds-b', ticketB, 2);
});
afterEach(async () => {
  await cloud.close();
});

describe("V9: kitchen alerts read at the manager's own outlet only", () => {
  it("the manager of outlet A reads A's kitchen alert", async () => {
    expect(await alertsOf(await read(manager))).toEqual([[outletA, ticketA]]);
  });

  it("isolation: the manager of outlet A never reads outlet B's alert, unscoped or with a query naming B", async () => {
    expect((await alertsOf(await read(manager))).filter(([outletId, ticketId]) => outletId === outletB || ticketId === ticketB)).toEqual([]);
    expect(await alertsOf(await read(manager, `?outletId=${outletB}`))).toEqual([]);
  });

  it("the owner reads both outlets' alerts, and B's alone with a query naming B", async () => {
    expect((await alertsOf(await read(owner))).sort()).toEqual([[outletA, ticketA], [outletB, ticketB]].sort());
    expect(await alertsOf(await read(owner, `?outletId=${outletB}`))).toEqual([[outletB, ticketB]]);
  });
});
