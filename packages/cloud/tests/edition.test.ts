import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GROUP_KIND, GroupId, Instant, StaffId, accept, buildRegistry, cliName, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, defineProjection, type Actor, type Pillar } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { buildCloud, type Cloud } from '../src/main.ts';
import { staffing } from './fixture-feature.ts';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

const Count = defineCommand({ kind: 'count stock', intent: 'Count the stock (toy).', actorKinds: ['staff'], schema: z.object({ units: z.number().int().min(0) }) });
const Counted = defineEvent({ kind: 'stock counted', version: 1, intent: 'The stock was counted (toy).', payload: z.object({ units: z.number().int().min(0) }), traits: GROUP_KIND });
const alphaDeclared = declareFeature([Count] as const, [Counted] as const)({
  name: 'alpha',
  pillar: 'WMS',
  intent: 'Fixture: a WMS feature.',
  commands: { 'count stock': { command: Count, emits: ['stock counted'], refuses: [] } },
  events: { 'stock counted': Counted },
});
const counts = defineProjection({ name: 'counts', intent: 'Units counted (toy).', consumes: [Counted], row: z.object({ units: z.number().int().min(0) }), keyOf: () => 'all', apply: (_row, event) => ({ units: event.payload.units }) });
const alphaDecider = deciderFor<typeof alphaDeclared>();
const alpha = defineFeature(alphaDeclared, {
  decider: alphaDecider.define({ 'count stock': alphaDecider.on('count stock', { load: () => ({}), decide: (_state, command) => accept([Counted.emit({ units: command.body.units }, {})]) }) }),
  records: [],
  projections: [counts],
  processes: [],
  seams: [],
  consumes: [],
});

const Ring = defineCommand({ kind: 'ring sale', intent: 'Ring up a sale (toy).', actorKinds: ['staff'], schema: z.object({ sen: z.number().int().min(0) }) });
const Rung = defineEvent({ kind: 'sale rung', version: 1, intent: 'A sale was rung up (toy).', payload: z.object({ sen: z.number().int().min(0) }), traits: GROUP_KIND });
const betaDeclared = declareFeature([Ring] as const, [Rung] as const)({
  name: 'beta',
  pillar: 'POS',
  intent: 'Fixture: a POS feature.',
  commands: { 'ring sale': { command: Ring, emits: ['sale rung'], refuses: [] } },
  events: { 'sale rung': Rung },
});
const sales = defineProjection({ name: 'sales', intent: 'Sales rung (toy).', consumes: [Rung], row: z.object({ sales: z.number().int().min(0) }), keyOf: () => 'all', apply: (row) => ({ sales: (row?.sales ?? 0) + 1 }) });
const betaDecider = deciderFor<typeof betaDeclared>();
const beta = defineFeature(betaDeclared, {
  decider: betaDecider.define({ 'ring sale': betaDecider.on('ring sale', { load: () => ({}), decide: (_state, command) => accept([Rung.emit({ sen: command.body.sen }, {})]) }) }),
  records: [],
  projections: [sales],
  processes: [],
  seams: [],
  consumes: [],
});

const Fold = defineCommand({ kind: 'fold sales', intent: 'Fold the sales into stock (toy).', actorKinds: ['staff'], schema: z.object({ units: z.number().int().min(0) }) });
const Folded = defineEvent({ kind: 'sales folded', version: 1, intent: 'The sales were folded into stock (toy).', payload: z.object({ units: z.number().int().min(0) }), traits: GROUP_KIND });
const gammaDeclared = declareFeature([Fold] as const, [Folded] as const)({
  name: 'gamma',
  pillar: ['WMS', 'POS'],
  intent: 'Fixture: a bridge that needs both WMS and POS.',
  commands: { 'fold sales': { command: Fold, emits: ['sales folded'], refuses: [] } },
  events: { 'sales folded': Folded },
});
const gammaDecider = deciderFor<typeof gammaDeclared>();
const gamma = defineFeature(gammaDeclared, {
  decider: gammaDecider.define({ 'fold sales': gammaDecider.on('fold sales', { load: () => ({}), decide: (_state, command) => accept([Folded.emit({ units: command.body.units }, {})]) }) }),
  records: [],
  projections: [],
  processes: [],
  seams: [],
  consumes: [],
});

const registry = buildRegistry([alpha, beta, gamma, ...staffing]);
const join = registry.edition();
if (join === undefined) throw new Error('the product registry keeps no edition');
const keeper = registry.commandKind(join.set.kind)?.feature.name ?? '';
const editionOf = (pillars: readonly Pillar[]): string => {
  const found = Object.entries(join.editions).find(([, on]) => on.length === pillars.length && pillars.every((pillar) => on.includes(pillar)));
  if (found === undefined) throw new Error(`no edition turns on exactly ${pillars.join(', ')}`);
  return found[0];
};
const WMS_ALONE = editionOf(['WMS']);
const SUITE = editionOf(['POS', 'KDS', 'CRM', 'WMS']);

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const STAFF_TOKEN = 'staff-token-for-tests-00000000000000';
const OPS_TOKEN = 'ops-token-for-tests-0000000000000000';
const EMAIL = 'owner@kampongmala.example';
const PASSWORD = 'correct horse battery staple';
const owner: Actor = { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' };

let cloud: Cloud;

beforeEach(async () => {
  cloud = await buildCloud({ registry, identityKeySecret: new TextEncoder().encode('edition-test-secret'), staffDevToken: { token: STAFF_TOKEN, staffId: FIXTURE_OWNER, groupId }, opsToken: OPS_TOKEN, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
  await cloud.store.groups.open(groupId, Instant.parse('2026-12-12T02:00:00.000Z'));
});
afterEach(async () => {
  await cloud.close();
});

const post = async (feature: string, kind: string, body: unknown, authorization: string) => {
  const response = await cloud.app.request(`/api/g/${groupId}/${feature}/${cliName(kind)}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', authorization } });
  return ((await response.json()) as { readonly result: { readonly outcome: string; readonly refusal?: string } }).result;
};
const asStaff = (feature: string, kind: string, body: unknown) => post(feature, kind, body, `Bearer ${STAFF_TOKEN}`);
const setEdition = (edition: string) => post(keeper, join.set.kind, { edition }, `Ops ${OPS_TOKEN}`);
const countStock = () => asStaff(alpha.name, Count.kind, { units: 3 });
const ringSale = () => asStaff(beta.name, Ring.kind, { sen: 150 });
const foldSales = () => asStaff(gamma.name, Fold.kind, { units: 2 });
const show = async (feature: string, projection: string) => {
  const response = await cloud.app.request(`/api/g/${groupId}/${feature}/show/${projection}`, { headers: { authorization: `Bearer ${STAFF_TOKEN}` } });
  return { status: response.status, result: ((await response.json()) as { readonly result: { readonly outcome: string; readonly refusal?: string; readonly rows?: readonly object[] } }).result };
};

describe("a group's edition", () => {
  it('a group nobody has set runs every pillar', async () => {
    expect(await countStock()).toMatchObject({ outcome: 'accepted' });
    expect(await ringSale()).toMatchObject({ outcome: 'accepted' });
  });

  it("a WMS-only group's POS command is refused before its body is read, its WMS command and the kernel's are accepted", async () => {
    expect(await setEdition(WMS_ALONE)).toMatchObject({ outcome: 'accepted' });
    expect(await ringSale()).toEqual({ outcome: 'refused', refusal: 'not in your edition' });
    expect(await asStaff(beta.name, Ring.kind, { sen: 'not a number' })).toEqual({ outcome: 'refused', refusal: 'not in your edition' });
    expect(await countStock()).toMatchObject({ outcome: 'accepted' });
    expect(await setEdition(WMS_ALONE)).toMatchObject({ outcome: 'accepted' });
  });

  it('the suite set again runs the POS command again', async () => {
    await setEdition(WMS_ALONE);
    await setEdition(SUITE);
    expect(await ringSale()).toMatchObject({ outcome: 'accepted' });
  });

  it("a feature that needs WMS and POS is refused in a WMS-only group and runs in the suite and in a group nobody has set", async () => {
    expect(await foldSales()).toMatchObject({ outcome: 'accepted' });
    await setEdition(WMS_ALONE);
    expect(await foldSales()).toEqual({ outcome: 'refused', refusal: 'not in your edition' });
    await setEdition(SUITE);
    expect(await foldSales()).toMatchObject({ outcome: 'accepted' });
  });

  it("only our ops set it: a manager's set is not allowed", async () => {
    expect(await asStaff(keeper, join.set.kind, { edition: WMS_ALONE })).toMatchObject({ outcome: 'not allowed' });
  });

  it('the refusal is kept in the command outcome log with who issued it', async () => {
    await setEdition(WMS_ALONE);
    await ringSale();
    const outcomes = await cloud.runtime.outcomes(groupId, owner, {});
    if (outcomes.outcome !== 'rows') throw new Error(`expected the log, got ${outcomes.outcome}`);
    expect(outcomes.rows.find((row) => row.kind === Ring.kind)).toMatchObject({ outcome: 'refused', refusal: 'not in your edition', actor: { kind: 'staff', staffId: FIXTURE_OWNER } });
  });

  it('a staff session lists the features the group runs, and offers commands of those only', async () => {
    await cloud.staff.add({ email: EMAIL, password: PASSWORD, groupId, role: 'owner', outletIds: [], by: owner });
    await setEdition(WMS_ALONE);
    const signedIn = await cloud.app.request('/api/auth/sign-in', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: PASSWORD }), headers: { 'content-type': 'application/json' } });
    const { staff } = (await signedIn.json()) as { readonly staff: { readonly staffId: StaffId; readonly features: readonly string[]; readonly commands: readonly string[]; readonly lists: readonly string[] } };
    expect(staff.features).toContain(alpha.name);
    expect(staff.features).toContain(keeper);
    expect(staff.features).not.toContain(beta.name);
    expect(staff.features).not.toContain(gamma.name);
    expect(staff.commands).toContain(`${alpha.name}/${cliName(Count.kind)}`);
    expect(staff.commands).not.toContain(`${beta.name}/${cliName(Ring.kind)}`);
    expect(staff.lists).toContain(`${alpha.name}/${counts.name}`);
    expect(staff.lists).not.toContain(`${beta.name}/${sales.name}`);
  });
});

describe("a group's edition, on reads", () => {
  it("a WMS-only group's read of a POS projection is refused 'not in your edition'; its WMS and kernel reads answer rows", async () => {
    await ringSale();
    await countStock();
    await setEdition(WMS_ALONE);
    expect(await show(beta.name, sales.name)).toEqual({ status: 409, result: { outcome: 'refused', refusal: 'not in your edition' } });
    expect(await show(alpha.name, counts.name)).toEqual({ status: 200, result: { outcome: 'rows', rows: [{ units: 3 }] } });
    expect(await show(keeper, join.projection.name)).toMatchObject({ status: 200, result: { outcome: 'rows' } });
  });

  it('a group nobody has set, and one set to the suite again, read the POS projection', async () => {
    await ringSale();
    expect(await show(beta.name, sales.name)).toEqual({ status: 200, result: { outcome: 'rows', rows: [{ sales: 1 }] } });
    await setEdition(WMS_ALONE);
    await setEdition(SUITE);
    expect(await show(beta.name, sales.name)).toEqual({ status: 200, result: { outcome: 'rows', rows: [{ sales: 1 }] } });
  });

  it('the refusal comes after the actor kind is let in: a caller who may not read the projection at all is still not allowed', async () => {
    await setEdition(WMS_ALONE);
    expect(await cloud.runtime.query(groupId, { kind: 'customer' }, beta.name, sales.name, undefined)).toEqual({ outcome: 'not allowed', actorKind: 'customer' });
    expect(await cloud.runtime.query(groupId, { kind: 'system', process: 'reader' }, beta.name, sales.name, undefined)).toEqual({ outcome: 'refused', refusal: 'not in your edition' });
  });
});
