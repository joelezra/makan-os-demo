import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GroupId, Instant, cliName, type Actor } from '@makan/contracts';
import { reveal } from '@makan/contracts/reveal';
import { buildCloud, type Cloud } from '@makan/cloud';
import { signedIn } from '@makan/cloud/testing';
import { SetLegalEntity } from '../../../organisation/domain/index.ts';
import { AddStockItem, AddSupplier, AddWarehouse } from '../../../wms/domain/index.ts';
import { feature as procurement } from '../../domain/index.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

const sc = GroupId.parse('0192a1b2-0000-7000-8000-0000000000a1');
const other = GroupId.parse('0192a1b2-0000-7000-8000-0000000000b2');
const AH_SENG = 'orders@ahseng.example.com';
const ONLY_AT_SC = 'sales@bukitkayu.example.com';
const SC_PASS = 'ahsengpassatscgroupdrawnbythebrowser0000001';
const OTHER_PASS = 'ahsengpassatothergroupdrawnbythebrowser0002';
const command = (kind: string): string => cliName(kind);

let cloud: Cloud;
const owners = new Map<GroupId, Actor>();

beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('procurement-across-groups-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
  const opened = Instant.parse('2026-12-01T08:00:00.000Z');
  await cloud.store.groups.open(sc, opened);
  await cloud.store.groups.open(other, opened);
  for (const [n, groupId] of [sc, other].entries()) owners.set(groupId, (await signedIn(cloud, { email: `owner${String(n)}@example.com`, password: 'a-long-enough-password', groupId, role: 'owner' })).actor);
});
afterEach(async () => {
  await cloud.close();
});

const Answer = z.object({ result: z.object({ outcome: z.string(), refusal: z.string().optional(), rows: z.array(z.record(z.string(), z.unknown())).optional() }).loose() });

async function call(groupId: GroupId, path: string, init: { readonly pass?: string; readonly body?: object } = {}): Promise<{ readonly status: number; readonly result: z.infer<typeof Answer>['result'] }> {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...(init.pass !== undefined && { authorization: `SupplierPass ${init.pass}` }) };
  const response = await cloud.app.request(`/api/g/${groupId}/${procurement.name}/${path}`, init.body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(init.body) });
  return { status: response.status, result: Answer.parse(await response.json()).result };
}

async function run(groupId: GroupId, kind: string, body: object, field?: string): Promise<string> {
  const owner = owners.get(groupId);
  if (owner === undefined) throw new Error(`no owner signed in to ${groupId}`);
  const outcome = await cloud.runtime.execute(groupId, owner, { kind, body });
  if (outcome.outcome !== 'accepted') throw new Error(`${kind} in ${groupId} was answered ${JSON.stringify(outcome)}`);
  await cloud.dispatcher.runOnce(groupId);
  return field === undefined ? '' : z.string().parse(z.record(z.string(), z.unknown()).parse(outcome.events[0]?.payload)[field]);
}

async function groupSendingToAhSeng(groupId: GroupId, warehouse: string, contacts: readonly string[]): Promise<string> {
  const legalEntityId = await run(groupId, SetLegalEntity.kind, { registeredName: `${warehouse} Sdn. Bhd.`, ssmNumber: '202601000123', oldSsmNumber: null, tin: 'C1000000000', sst: null, msicCode: '56101', businessActivity: 'Restaurant', address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' }, contactNumber: '+60123450100' }, 'legalEntityId');
  const stockLocationId = await run(groupId, AddWarehouse.kind, { legalEntityId, name: warehouse, address: 'Lot 12, Jalan Utas 15/7, Shah Alam' }, 'stockLocationId');
  const stockItemId = await run(groupId, AddStockItem.kind, { code: '119', name: 'Beef slices', baseUnit: 'gram', category: 'other' }, 'stockItemId');
  const supplierId = await run(groupId, AddSupplier.kind, { code: 'AS01', name: 'Ah Seng Trading' }, 'supplierId');
  for (const [n, email] of contacts.entries()) await run(groupId, procurement.commands['add supplier contact'].command.kind, { supplierId, name: `Contact ${String(n + 1)}`, email });
  const purchaseOrderId = await run(groupId, procurement.commands['raise purchase order'].command.kind, { stockLocationId, supplierId, wantedBy: '2099-02-01', lines: [{ stockItemId, baseUnits: 40_000, costSen: 128_000 }] }, 'purchaseOrderId');
  await run(groupId, procurement.commands['send purchase order'].command.kind, { purchaseOrderId, way: 'portal' });
  return purchaseOrderId;
}

async function signIn(groupId: GroupId, email: string, pass: string): Promise<string> {
  const started = await cloud.runtime.execute(groupId, { kind: 'customer' }, { kind: procurement.commands['start supplier sign-in'].command.kind, body: { email } });
  if (started.outcome !== 'accepted') throw new Error(`starting the sign-in was answered ${JSON.stringify(started)}`);
  await cloud.dispatcher.runOnce(groupId);
  const challengeId = z.object({ challengeId: z.string() }).parse(started.events[0]?.payload).challengeId;
  const link = signInLinksTo(email).at(-1);
  if (link?.token == null) return 'no link';
  const token = link.token;
  return (await call(groupId, command(procurement.commands['sign in supplier'].command.kind), { body: { challengeId, token, pass } })).result.outcome;
}

const signInLinksTo = (email: string) => (cloud.emulators?.['outbound message']?.observed() ?? []).filter((sent) => reveal<string>(sent.to) === email && sent.message === 'sign-in link');

const ordersSeen = async (groupId: GroupId, pass: string) => call(groupId, `show/supplier-purchase-orders`, { pass });

describe('the supplier portal across groups', () => {
  it("shows a supplier's contact only the orders of the group it signed in to, and refuses its pass in any other group", async () => {
    const scOrder = await groupSendingToAhSeng(sc, 'SC warehouse', [AH_SENG, ONLY_AT_SC]);
    const otherOrder = await groupSendingToAhSeng(other, 'Other warehouse', [AH_SENG]);
    expect(await signIn(sc, AH_SENG, SC_PASS)).toBe('accepted');
    expect(await signIn(other, AH_SENG, OTHER_PASS)).toBe('accepted');

    const atSc = await ordersSeen(sc, SC_PASS);
    expect(atSc.status).toBe(200);
    expect(atSc.result.rows?.map((row) => row['purchaseOrderId'])).toEqual([scOrder]);
    const atOther = await ordersSeen(other, OTHER_PASS);
    expect(atOther.result.rows?.map((row) => row['purchaseOrderId'])).toEqual([otherOrder]);

    expect(await ordersSeen(other, SC_PASS)).toMatchObject({ status: 401, result: { outcome: 'unauthenticated', refusal: 'unknown supplier pass' } });
    expect(await ordersSeen(sc, OTHER_PASS)).toMatchObject({ status: 401, result: { outcome: 'unauthenticated', refusal: 'unknown supplier pass' } });
    expect(await call(other, command(procurement.commands['confirm purchase order'].command.kind), { pass: SC_PASS, body: { purchaseOrderId: otherOrder } })).toMatchObject({ status: 401, result: { outcome: 'unauthenticated', refusal: 'unknown supplier pass' } });
    expect(await call(sc, command(procurement.commands['confirm purchase order'].command.kind), { pass: SC_PASS, body: { purchaseOrderId: otherOrder } })).toMatchObject({ status: 409, result: { outcome: 'refused', refusal: 'unknown purchase order' } });
  });

  it('sends no sign-in link to an address that is a contact only in another group', async () => {
    await groupSendingToAhSeng(sc, 'SC warehouse', [AH_SENG, ONLY_AT_SC]);
    await groupSendingToAhSeng(other, 'Other warehouse', [AH_SENG]);
    const before = signInLinksTo(ONLY_AT_SC).length;
    const started = await cloud.runtime.execute(other, { kind: 'customer' }, { kind: procurement.commands['start supplier sign-in'].command.kind, body: { email: ONLY_AT_SC } });
    expect(started.outcome).toBe('accepted');
    await cloud.dispatcher.runOnce(other);
    expect(signInLinksTo(ONLY_AT_SC).length).toBe(before);
    expect(await signIn(other, ONLY_AT_SC, 'bukitkayupasstriedatothergroupbythebrowser3')).toBe('no link');
  });
});
