import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { GROUP_KIND, OutletId, RecordId, accept, buildRegistry, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, defineProjection } from '@makan/contracts';
import * as access from '../staff-access.ts';
import { AccountRole, COUNTER_GATE, NAMED_OWNER_ONLY, OUTLET_ID_GATE, SHARED_GATE, StaffAccess, StaffSession, gateCommand, readableOutlets } from '../staff-access.ts';

const staffId = '0192a1b2-0000-7000-8000-00000000d001';
const groupId = '0192a1b2-0000-7000-8000-000000000001';
const km = OutletId.parse('0192a1b2-0000-7000-8000-0000000071a0');
const b = OutletId.parse('0192a1b2-0000-7000-8000-0000000071b0');
const ADMITTED = { admitted: true };
const NOT_ALLOWED = { admitted: false, refusal: 'not allowed' };

const operationsManagerAccess = () => StaffAccess.safeParse({ role: 'operations-manager' });
const owner = StaffAccess.parse({ role: 'owner' });
const kmManager = StaffAccess.parse({ role: 'outlet-manager', outletIds: [km] });
const OPERATIONS_GATE = (access as Record<string, unknown>)['OPERATIONS_GATE'] as Parameters<typeof gateCommand>[0];

describe('plan 445 step 2: the operations manager in the contract', () => {
  it('B1: the account roles are owner, operations-manager, outlet-manager, warehouse-manager, in that order, and an operations manager carries no outlet list', () => {
    expect(AccountRole.options).toEqual(['owner', 'operations-manager', 'outlet-manager', 'warehouse-manager']);
    expect(operationsManagerAccess()).toEqual({ success: true, data: { role: 'operations-manager' } });
    expect(StaffSession.safeParse({ staffId, groupId, role: 'operations-manager' }).success).toBe(true);
    expect(AccountRole.safeParse('manager').success).toBe(false);
  });

  it('B3: every gate that admits an outlet manager admits an operations manager, at any outlet, a station unresolved or not', () => {
    for (const gate of [OUTLET_ID_GATE, COUNTER_GATE, SHARED_GATE]) expect(gate.roles).toEqual(['owner', 'operations-manager', 'outlet-manager']);
    const held = operationsManagerAccess();
    expect(held.success).toBe(true);
    if (!held.success) return;
    expect(gateCommand(OUTLET_ID_GATE, held.data, { outletId: km })).toEqual(ADMITTED);
    expect(gateCommand(OUTLET_ID_GATE, held.data, { outletId: b })).toEqual(ADMITTED);
    expect(gateCommand(OUTLET_ID_GATE, held.data, { unresolved: true })).toEqual(ADMITTED);
    expect(gateCommand(COUNTER_GATE, held.data, { unresolved: true })).toEqual(ADMITTED);
    expect(gateCommand(SHARED_GATE, held.data, { shared: true })).toEqual(ADMITTED);
    expect(readableOutlets(held.data)).toBe('every outlet');
    expect(gateCommand(OUTLET_ID_GATE, kmManager, { outletId: b })).toEqual({ admitted: false, refusal: 'outside your outlets' });
  });

  it('B6: a command that declares no gate refuses an operations manager `not allowed`, and one whose spec names the owner refuses `owner only`', () => {
    const held = operationsManagerAccess();
    expect(held.success).toBe(true);
    if (!held.success) return;
    const { staff } = defineCommand({ kind: 'tock', intent: 'x', actorKinds: ['staff'], schema: z.object({}) });
    expect(gateCommand(staff, held.data, { outletId: km })).toEqual(NOT_ALLOWED);
    expect(gateCommand(NAMED_OWNER_ONLY, held.data, { outletId: km })).toEqual({ admitted: false, refusal: 'owner only' });
    expect(gateCommand(staff, owner, { outletId: km })).toEqual(ADMITTED);
  });

  it('B6: OPERATIONS_GATE admits the owner and the operations manager, names no outlet, and refuses an outlet manager `not allowed` at their own outlet', () => {
    expect(OPERATIONS_GATE).toEqual({ roles: ['owner', 'operations-manager'], refusal: 'not allowed' });
    const held = operationsManagerAccess();
    expect(held.success).toBe(true);
    if (!held.success) return;
    expect(gateCommand(OPERATIONS_GATE, held.data, { unresolved: true })).toEqual(ADMITTED);
    expect(gateCommand(OPERATIONS_GATE, owner, { unresolved: true })).toEqual(ADMITTED);
    expect(gateCommand(OPERATIONS_GATE, kmManager, { outletId: km })).toEqual(NOT_ALLOWED);
    expect(buildRegistry([featureGated(OPERATIONS_GATE)]).commandKind('tick')).toBeDefined();
  });

  it('B6: the registry refuses to build on a gate that admits an outlet manager and leaves the operations manager out, or admits an operations manager and leaves the owner out', () => {
    expect(() => buildRegistry([featureGated({ roles: ['owner', 'outlet-manager'], outlet: { shared: true } })])).toThrow(/the staff gate of 'tick' cannot stand: it leaves the operations manager out/);
    expect(() => buildRegistry([featureGated({ roles: ['operations-manager'], refusal: 'not allowed' })])).toThrow(/it leaves the owner out/);
    expect(() => buildRegistry([featureGated({ roles: ['owner', 'manager'], refusal: 'not allowed' })])).toThrow(/it names 'manager', which is no account role/);
  });

  it('B4: a list names an operations manager as `all` or not at all: a read by outlet field or by key under that role makes the projection refuse to build', () => {
    const named = () => defineProjection({ ...ticksSpec, staffReads: { 'operations-manager': 'all' } as never }).staffReads;
    expect(named).not.toThrow();
    expect(named()).toEqual({ 'operations-manager': 'all' });
    expect(() => defineProjection({ ...ticksSpec, staffReads: { 'operations-manager': { outletField: 'outletId' } } as never })).toThrow(/its staffReads for 'operations-manager' is all or nothing/);
    expect(() => defineProjection({ ...ticksSpec, staffReads: { manager: 'all' } as never })).toThrow(/its staffReads names 'manager', which no list may name/);
  });
});

const Ticked = defineEvent({ kind: 'ticked', version: 1, intent: 'x', payload: z.object({ tickId: RecordId }), traits: GROUP_KIND });
const ticksSpec = {
  name: 'ticks',
  intent: 'x',
  consumes: [Ticked],
  row: z.object({ outletId: OutletId, count: z.number() }),
  keyOf: () => 'all',
  apply: (row: { outletId: OutletId; count: number } | undefined) => ({ outletId: row?.outletId ?? km, count: (row?.count ?? 0) + 1 }),
} as const;

function featureGated(staff: unknown) {
  const Tick = defineCommand({ kind: 'tick', intent: 'x', actorKinds: ['staff'], schema: z.object({ tickId: RecordId }) });
  const gated = { ...Tick, staff } as typeof Tick;
  const declared = declareFeature([gated], [Ticked])({ name: 'gated', pillar: 'none', intent: 'x', commands: { tick: { command: gated, emits: ['ticked'], refuses: [] } }, events: { ticked: Ticked } });
  const { on, define } = deciderFor<typeof declared>();
  return defineFeature(declared, { decider: define({ tick: on('tick', { load: () => ({}), decide: (_state, command) => accept([Ticked.emit({ tickId: command.body.tickId }, {})]) }) }), records: [], projections: [], processes: [], seams: [], consumes: [] });
}
