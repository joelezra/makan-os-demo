import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { GROUP_KIND, OutletId, RecordId, accept, buildRegistry, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, defineProjection } from '@makan/contracts';
import { AccountRole, ActorRole, COUNTER_GATE, LegacyRole, NAMED_OWNER_ONLY, OUTLET_ID_GATE, SHARED_GATE, StaffAccess, StaffSession, gateCommand, readableOutlets } from '../staff-access.ts';

/**
 * The staff roles (fnb-pos docs/spec/staff-roles.md, R1, R2, section 3), each
 * case named by its spec case: the parsers, the one gate for commands, the
 * outlets a list is read at, and the registry refusing a gate or a list read
 * that reached it past the types.
 */
const staffId = '0192a1b2-0000-7000-8000-00000000d001';
const groupId = '0192a1b2-0000-7000-8000-000000000001';
const kmTest = '0192a1b2-0000-7000-8000-0000000071a0';
const outletB = '0192a1b2-0000-7000-8000-0000000071b0';

describe('staff roles: no `manager` anywhere (R2, 6.20, 6.21)', () => {
  it('an account role is an owner, an operations manager, an outlet manager or a warehouse manager, and `manager` or `cashier` does not parse', () => {
    expect(AccountRole.options).toEqual(['owner', 'operations-manager', 'outlet-manager', 'warehouse-manager']);
    expect(AccountRole.safeParse('manager').success).toBe(false);
    expect(AccountRole.safeParse('cashier').success).toBe(false);
  });

  it('a session naming `manager` is refused by the parser, never read as either role (6.20)', () => {
    expect(StaffSession.safeParse({ staffId, groupId, role: 'manager' }).success).toBe(false);
    expect(StaffSession.safeParse({ staffId, groupId, role: 'manager', outletIds: [kmTest] }).success).toBe(false);
  });

  it('a logged actor from before the migration keeps its role as a legacy role', () => {
    expect(LegacyRole.options).toEqual(['manager', 'cashier']);
  });

  it('6.20: an event logged before the migration with actor role `manager` still reads, and no gate admits it', () => {
    expect(ActorRole.safeParse('manager').success).toBe(true);
    expect(StaffAccess.safeParse({ role: 'manager' }).success).toBe(false);
  });

  it('6.21: the registry refuses to build when a command or list declaration names `manager` or `cashier`', () => {
    expect(() => buildRegistry([featureGated({ roles: ['owner', 'manager'], outlet: { shared: true } })])).toThrow(/gated: the staff gate of 'tick' cannot stand: it names 'manager', which is no account role/);
    expect(() => buildRegistry([featureGated({ roles: ['cashier'], refusal: 'not allowed' })])).toThrow(/it names 'cashier', which is no account role/);
    expect(() => defineProjection({ ...ticksSpec, staffReads: { manager: 'all' } as never })).toThrow(/projection 'ticks': its staffReads names 'manager', which no list may name/);
    expect(() => defineProjection({ ...ticksSpec, staffReads: { cashier: 'all' } as never })).toThrow(/its staffReads names 'cashier', which no list may name/);
  });
});

describe('staff roles: the scope is part of the role (R1)', () => {
  it('an owner carries no outlet list; an outlet manager carries one or more outlets, none twice', () => {
    expect(StaffAccess.parse({ role: 'owner' })).toEqual({ role: 'owner' });
    expect(StaffSession.parse({ staffId, groupId, role: 'outlet-manager', outletIds: [kmTest, outletB] })).toMatchObject({ role: 'outlet-manager', outletIds: [kmTest, outletB] });
    expect(StaffAccess.safeParse({ role: 'outlet-manager', outletIds: [] }).success).toBe(false);
    expect(StaffAccess.safeParse({ role: 'outlet-manager' }).success).toBe(false);
    expect(StaffAccess.safeParse({ role: 'outlet-manager', outletIds: [kmTest, kmTest] }).success).toBe(false);
  });
});

describe('staff roles: one gate for commands and lists (R5, R6, R7, section 3)', () => {
  const km = OutletId.parse(kmTest);
  const b = OutletId.parse(outletB);
  const owner = StaffAccess.parse({ role: 'owner' });
  const kmManager = StaffAccess.parse({ role: 'outlet-manager', outletIds: [km] });

  it('6.17 owner only by default: a command declared with no gate refuses an outlet manager and admits the owner', () => {
    const { staff } = defineCommand({ kind: 'tock', intent: 'x', actorKinds: ['staff'], schema: z.object({}) });
    expect(gateCommand(staff, kmManager, { outletId: km })).toEqual({ admitted: false, refusal: 'not allowed' });
    expect(gateCommand(staff, owner, { outletId: km })).toEqual({ admitted: true });
    expect(gateCommand(NAMED_OWNER_ONLY, kmManager, { outletId: km })).toEqual({ admitted: false, refusal: 'owner only' });
  });

  it('6.18: a command that admits outlet managers but names no outlet and is not shared makes the registry refuse to build', () => {
    expect(() => buildRegistry([featureGated({ roles: ['owner', 'operations-manager', 'outlet-manager'] })])).toThrow(/the staff gate of 'tick' cannot stand: it admits outlet managers and names no outlet/);
    expect(() => buildRegistry([featureGated({ roles: ['owner', 'operations-manager', 'outlet-manager'], outlet: { in: 'nowhere' } })])).toThrow(/its outlet is none of envelope, a body field, fromStation or shared/);
    expect(() => buildRegistry([featureGated({ roles: ['outlet-manager'], outlet: { shared: true } })])).toThrow(/it leaves the owner out/);
    expect(() => buildRegistry([featureGated({ roles: ['owner', 'outlet-manager', 'operations-manager'], outlet: { shared: true } })])).toThrow(/its roles are no tier/);
    expect(() => buildRegistry([featureGated({ roles: ['owner', 'operations-manager'], outlet: { shared: true } })])).toThrow(/a gate that admits no outlet manager refuses/);
    expect(buildRegistry([featureGated(SHARED_GATE)]).commandKind('tick')).toBeDefined();
  });

  it("isolation (Q3): a counter command (fromStation) at another outlet's station, or with no station resolved, refuses an outlet manager `outside your outlets`; an unresolved outlet never admits one", () => {
    const outside = { admitted: false, refusal: 'outside your outlets' };
    expect(gateCommand(COUNTER_GATE, kmManager, { outletId: km })).toEqual({ admitted: true });
    expect(gateCommand(COUNTER_GATE, kmManager, { outletId: b })).toEqual(outside);
    expect(gateCommand(COUNTER_GATE, kmManager, { unresolved: true })).toEqual(outside);
    expect(gateCommand(OUTLET_ID_GATE, kmManager, { unresolved: true })).toEqual(outside);
    expect(gateCommand(COUNTER_GATE, kmManager, { shared: true })).toEqual(outside);
    expect(gateCommand(COUNTER_GATE, owner, { unresolved: true })).toEqual({ admitted: true });
    expect(gateCommand(SHARED_GATE, kmManager, { shared: true })).toEqual({ admitted: true });
  });

  it("isolation (6.3): the command gate refuses `outside your outlets` for an outlet the command names that is not the outlet manager's, before decide", () => {
    expect(gateCommand(OUTLET_ID_GATE, kmManager, { outletId: b })).toEqual({ admitted: false, refusal: 'outside your outlets' });
    expect(gateCommand(OUTLET_ID_GATE, kmManager, { outletId: km })).toEqual({ admitted: true });
    expect(gateCommand(OUTLET_ID_GATE, owner, { outletId: b })).toEqual({ admitted: true });
  });

  it('isolation (6.7): the readable outlets are every outlet for an owner and only their own for an outlet manager, and a list read by an outlet field its row lacks makes the projection refuse to build', () => {
    expect(readableOutlets(owner)).toBe('every outlet');
    expect(readableOutlets(kmManager)).toEqual([kmTest]);
    expect(defineProjection({ ...ticksSpec, staffReads: { 'outlet-manager': { outletField: 'outletId' } } }).staffReads).toEqual({ 'outlet-manager': { outletField: 'outletId' } });
    expect(() => defineProjection({ ...ticksSpec, staffReads: { 'outlet-manager': { outletField: 'stationId' } } as never })).toThrow(/its staffReads for 'outlet-manager' names 'stationId', which its row does not hold/);
    expect(() => defineProjection({ ...ticksSpec, staffReads: { 'outlet-manager': { oneOf: ['phone'] } } })).toThrow(/names 'phone', which its query does not hold/);
  });
});

const Ticked = defineEvent({ kind: 'ticked', version: 1, intent: 'x', payload: z.object({ tickId: RecordId }), traits: GROUP_KIND });
const ticksSpec = {
  name: 'ticks',
  intent: 'x',
  consumes: [Ticked],
  row: z.object({ outletId: OutletId, count: z.number() }),
  keyOf: () => 'all',
  apply: (row: { outletId: OutletId; count: number } | undefined) => ({ outletId: row?.outletId ?? OutletId.parse(kmTest), count: (row?.count ?? 0) + 1 }),
} as const;

/** A one-command feature whose command carries `gate`, as a cast or a fixture would hand it to the registry past the types. */
function featureGated(gate: unknown) {
  const Tick = defineCommand({ kind: 'tick', intent: 'x', actorKinds: ['staff'], staff: gate as typeof SHARED_GATE, schema: z.object({ tickId: RecordId }) });
  const declared = declareFeature([Tick] as const, [Ticked] as const)({ name: 'gated', pillar: 'none', intent: 'x', commands: { tick: { command: Tick, emits: ['ticked'], refuses: [] } }, events: { ticked: Ticked } });
  const { on, define } = deciderFor<typeof declared>();
  return defineFeature(declared, {
    decider: define({ tick: on('tick', { load: () => ({}), decide: (_state, command) => accept([Ticked.emit({ tickId: command.body.tickId }, {})]) }) }),
    records: [],
    projections: [],
    processes: [],
    seams: [],
    consumes: [],
  });
}
