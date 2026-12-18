import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given } from '@makan/contracts/testing';
import { BrandSet, OutletSet, feature as organisation } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const ownerId = '0192a1b2-0000-7000-8000-0000000000aa';
const secondOwner = '0192a1b2-0000-7000-8000-0000000000ab';
const newcomer = '0192a1b2-0000-7000-8000-0000000000bb';
const opsId = '0192a1b2-0000-7000-8000-0000000000c1';
const otherOps = '0192a1b2-0000-7000-8000-0000000000c2';
const kmManager = '0192a1b2-0000-7000-8000-0000000000d1';
const outletB = '0192a1b2-0000-7000-8000-0000000071b0';
const brandId = '0192a1b2-0000-7000-8000-00000000b001';
const kmTest = '0192a1b2-0000-7000-8000-0000000071a0';
const owner = { actor: { kind: 'staff', staffId: ownerId, role: 'owner' }, at: '2026-12-10T10:00:00+08:00' };
const ops = { actor: { kind: 'staff', staffId: opsId, role: 'operations-manager' }, access: { role: 'operations-manager' }, at: '2026-12-10T10:00:00+08:00' };

const opened = [
  { kind: 'staff added', payload: { staffId: ownerId, role: 'owner', outletIds: [] } },
  { kind: BrandSet.kind, payload: { brandId, name: 'KampongMala' } },
  { kind: OutletSet.kind, payload: { outletId: kmTest, brandId, name: 'KM Test', reportingHour: 0 } },
];
const staffed = [
  ...opened,
  { kind: OutletSet.kind, payload: { outletId: outletB, brandId, name: 'Outlet B', reportingHour: 0 } },
  { kind: 'staff added', payload: { staffId: secondOwner, role: 'owner', outletIds: [] } },
  { kind: 'staff added', payload: { staffId: opsId, role: 'operations-manager', outletIds: [] } },
  { kind: 'staff added', payload: { staffId: otherOps, role: 'operations-manager', outletIds: [] } },
  { kind: 'staff added', payload: { staffId: kmManager, role: 'outlet-manager', outletIds: [kmTest] } },
];
const OWNER_ONLY = { outcome: 'refused', refusal: 'owner only' };
const on = (events: readonly { kind: string; payload: unknown }[]) => given(feature, groupId, organisation).events(events);
const decisionOrThrownMessage = (run: () => { readonly decision: unknown }): unknown => {
  try {
    return run().decision;
  } catch (error) {
    return `threw: ${error instanceof Error ? error.message.slice(0, 160) : String(error)}`;
  }
};

describe('plan 445 steps 2 and 3: the staff decider and the operations manager', () => {
  it('B1: an owner adds an operations manager with no outlets: `staff added` holds role operations-manager and no outlet', () => {
    expect(decisionOrThrownMessage(() => on(opened).when({ kind: 'add staff', body: { staffId: newcomer, role: 'operations-manager' } }, owner))).toMatchObject({
      outcome: 'accepted',
      events: [{ kind: 'staff added', payload: { staffId: newcomer, role: 'operations-manager', outletIds: [] } }],
    });
  });

  it('B1: an owner makes a second owner an operations manager: `staff role set` holds role operations-manager and no outlet', () => {
    const withSecond = [...opened, { kind: 'staff added', payload: { staffId: secondOwner, role: 'owner', outletIds: [] } }];
    expect(decisionOrThrownMessage(() => on(withSecond).when({ kind: 'set staff role', body: { staffId: secondOwner, role: 'operations-manager' } }, owner))).toMatchObject({
      outcome: 'accepted',
      events: [{ kind: 'staff role set', payload: { staffId: secondOwner, role: 'operations-manager', outletIds: [] } }],
    });
  });

  it('B2: an operations manager named with an outlet is refused `operations manager holds every outlet`, on add and on a role change', () => {
    expect(decisionOrThrownMessage(() => on(opened).when({ kind: 'add staff', body: { staffId: newcomer, role: 'operations-manager', outletIds: [kmTest] } }, owner))).toMatchObject({ outcome: 'refused', refusal: 'operations manager holds every outlet' });
    const withSecond = [...opened, { kind: 'staff added', payload: { staffId: secondOwner, role: 'owner', outletIds: [] } }];
    expect(decisionOrThrownMessage(() => on(withSecond).when({ kind: 'set staff role', body: { staffId: secondOwner, role: 'operations-manager', outletIds: [kmTest] } }, owner))).toMatchObject({ outcome: 'refused', refusal: 'operations manager holds every outlet' });
  });

  it("F2: the group's only owner made an operations manager is refused `last owner`", () => {
    expect(decisionOrThrownMessage(() => on(opened).when({ kind: 'set staff role', body: { staffId: ownerId, role: 'operations-manager' } }, owner))).toMatchObject({ outcome: 'refused', refusal: 'last owner' });
  });

  it('B2: `set staff outlets` on an operations manager is refused `not an outlet manager`', () => {
    const withOps = [...opened, { kind: 'staff added', payload: { staffId: newcomer, role: 'operations-manager', outletIds: [] } }];
    expect(decisionOrThrownMessage(() => on(withOps).when({ kind: 'set staff outlets', body: { staffId: newcomer, outletIds: [kmTest] } }, owner))).toMatchObject({ outcome: 'refused', refusal: 'not an outlet manager' });
  });

  it('B5: an operations manager adds an outlet manager, sets their outlets and role, resets their password and ends them: each accepted with its event', () => {
    expect(decisionOrThrownMessage(() => on(staffed).when({ kind: 'add staff', body: { staffId: newcomer, role: 'outlet-manager', outletIds: [kmTest] } }, ops))).toMatchObject({ outcome: 'accepted', events: [{ kind: 'staff added', payload: { staffId: newcomer, role: 'outlet-manager', outletIds: [kmTest] } }] });
    expect(decisionOrThrownMessage(() => on(staffed).when({ kind: 'set staff outlets', body: { staffId: kmManager, outletIds: [kmTest, outletB] } }, ops))).toMatchObject({ outcome: 'accepted', events: [{ kind: 'staff outlets set', payload: { staffId: kmManager, outletIds: [kmTest, outletB] } }] });
    expect(decisionOrThrownMessage(() => on(staffed).when({ kind: 'set staff role', body: { staffId: kmManager, role: 'outlet-manager', outletIds: [outletB] } }, ops))).toMatchObject({ outcome: 'accepted', events: [{ kind: 'staff role set', payload: { staffId: kmManager, role: 'outlet-manager', outletIds: [outletB] } }] });
    expect(decisionOrThrownMessage(() => on(staffed).when({ kind: 'reset staff password', body: { staffId: kmManager } }, ops))).toMatchObject({ outcome: 'accepted', events: [{ kind: 'staff password reset', payload: { staffId: kmManager } }] });
    expect(decisionOrThrownMessage(() => on(staffed).when({ kind: 'end staff', body: { staffId: kmManager } }, ops))).toMatchObject({ outcome: 'accepted', events: [{ kind: 'staff ended', payload: { staffId: kmManager } }] });
  });

  it('F3: an operations manager who adds an owner or an operations manager is refused `owner only`', () => {
    for (const role of ['owner', 'operations-manager']) expect([role, decisionOrThrownMessage(() => on(staffed).when({ kind: 'add staff', body: { staffId: newcomer, role } }, ops))]).toEqual([role, OWNER_ONLY]);
  });

  it('F3: an operations manager who makes an outlet manager, or themselves, an owner or an operations manager is refused `owner only`', () => {
    for (const staffId of [kmManager, opsId]) for (const role of ['owner', 'operations-manager']) expect([staffId, role, decisionOrThrownMessage(() => on(staffed).when({ kind: 'set staff role', body: { staffId, role } }, ops))]).toEqual([staffId, role, OWNER_ONLY]);
  });

  it("F3: an operations manager who changes an owner's, another operations manager's or their own role, outlets or password, or ends one of them, is refused `owner only`", () => {
    for (const staffId of [ownerId, secondOwner, otherOps, opsId]) {
      const attempts = [
        { kind: 'set staff role', body: { staffId, role: 'outlet-manager', outletIds: [kmTest] } },
        { kind: 'set staff outlets', body: { staffId, outletIds: [kmTest] } },
        { kind: 'reset staff password', body: { staffId } },
        { kind: 'end staff', body: { staffId } },
      ];
      for (const attempt of attempts) expect([staffId, attempt.kind, decisionOrThrownMessage(() => on(staffed).when(attempt, ops))]).toEqual([staffId, attempt.kind, OWNER_ONLY]);
    }
  });

  it("F3: an operations manager who ends or demotes the group's only owner is refused `owner only`, and an owner who does is still refused `last owner`", () => {
    const oneOwner = [...opened, { kind: 'staff added', payload: { staffId: opsId, role: 'operations-manager', outletIds: [] } }];
    expect(decisionOrThrownMessage(() => on(oneOwner).when({ kind: 'end staff', body: { staffId: ownerId } }, ops))).toEqual(OWNER_ONLY);
    expect(decisionOrThrownMessage(() => on(oneOwner).when({ kind: 'set staff role', body: { staffId: ownerId, role: 'outlet-manager', outletIds: [kmTest] } }, ops))).toEqual(OWNER_ONLY);
    expect(decisionOrThrownMessage(() => on(oneOwner).when({ kind: 'end staff', body: { staffId: ownerId } }, owner))).toMatchObject({ outcome: 'refused', refusal: 'last owner' });
  });

  it('F3: an owner still makes an outlet manager an owner, ends a second owner and ends an operations manager', () => {
    expect(decisionOrThrownMessage(() => on(staffed).when({ kind: 'set staff role', body: { staffId: kmManager, role: 'owner' } }, owner))).toMatchObject({ outcome: 'accepted' });
    expect(decisionOrThrownMessage(() => on(staffed).when({ kind: 'end staff', body: { staffId: secondOwner } }, owner))).toMatchObject({ outcome: 'accepted' });
    expect(decisionOrThrownMessage(() => on(staffed).when({ kind: 'end staff', body: { staffId: opsId } }, owner))).toMatchObject({ outcome: 'accepted' });
  });
});
