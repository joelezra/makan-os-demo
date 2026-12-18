import { describe, expect, it } from 'vitest';
import * as access from '../staff-access.ts';
import { gateProblem } from '../staff-access.ts';

type ManagesRole = (by: string, role: string) => boolean;
const managesRole = (by: string, role: string): boolean | string => {
  const declared = (access as Record<string, unknown>)['managesRole'];
  return typeof declared === 'function' ? (declared as ManagesRole)(by, role) : 'staff-access.ts exports no managesRole';
};
const BY = ['owner', 'operations-manager', 'outlet-manager'];
const ROLES = ['owner', 'operations-manager', 'outlet-manager', 'cashier'];
const table = () => Object.fromEntries(BY.map((by) => [by, ROLES.filter((role) => managesRole(by, role) === true)]));

describe('plan 445 step 3: who manages whose account, in the contract', () => {
  it('F3: an owner manages an account of every role, an operations manager only the roles below their own, an outlet manager none', () => {
    expect(managesRole('operations-manager', 'outlet-manager')).toBe(true);
    expect(table()).toEqual({
      owner: ['owner', 'operations-manager', 'outlet-manager', 'cashier'],
      'operations-manager': ['outlet-manager', 'cashier'],
      'outlet-manager': [],
    });
  });

  it('F3: an operations manager manages neither an owner, nor another operations manager, nor themselves', () => {
    expect(['owner', 'operations-manager'].map((role) => managesRole('operations-manager', role))).toEqual([false, false]);
  });

  it('F7: a gate of the owner and the operations manager that refuses `owner only` cannot stand, and one that refuses `not allowed` can', () => {
    expect(gateProblem({ roles: ['owner', 'operations-manager'], refusal: 'not allowed' })).toBeNull();
    expect(gateProblem({ roles: ['owner'], refusal: 'owner only' })).toBeNull();
    expect(gateProblem({ roles: ['owner', 'operations-manager'], refusal: 'owner only' })).toEqual(expect.stringContaining('not allowed'));
  });
});
