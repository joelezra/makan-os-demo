import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given } from '@makan/contracts/testing';
import { feature } from '../index.ts';

/**
 * The staff decider's decisions, fnb-pos docs/spec/staff-roles.md R9 to R13.
 */
const groupId = '0192a1b2-0000-7000-8000-000000000001';
const staff = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: '2026-11-23T10:00:00+08:00' };
const nobody = '0192a1b2-0000-7000-8000-0000000000bb';
const anotherGroupsOutlet = '0192a1b2-0000-7000-8000-00000000dead';

describe('staff decider (shape)', () => {
  it("refuses an outlet the group does not have, another group's included (6.14)", () => {
    expect(given(feature, groupId).events([]).when({ kind: 'add staff', body: { staffId: nobody, role: 'outlet-manager', outletIds: [anotherGroupsOutlet] } }, staff)).toRefuse('unknown outlet');
  });

  for (const kind of ['set staff role', 'set staff outlets', 'reset staff password', 'end staff'] as const) {
    it(`${kind}: refuses an account the group never added`, () => {
      const body = kind === 'set staff role' ? { staffId: nobody, role: 'owner' } : kind === 'set staff outlets' ? { staffId: nobody, outletIds: [anotherGroupsOutlet] } : { staffId: nobody };
      expect(given(feature, groupId).events([]).when({ kind, body }, staff)).toRefuse('unknown account');
    });
  }
});
