import { GROUP_ROW, accept, deciderFor, managesRole, refuse, row, type AccountRole, type Actor, type ActorRole, type OutletId, type StaffAccess, type StaffId, type StockLocationId } from '@makan/contracts';
import { outlets } from '../../organisation/domain/index.ts';
import { StaffAdded, StaffEnded, StaffOutletsSet, StaffPasswordReset, StaffRoleSet, StaffStockLocationsSet } from './events.ts';
import type { declared } from './manifest.ts';
import { staffList, staffOwners, type OwnersRow, type StaffRow } from './projections.ts';

const { on, define } = deciderFor<typeof declared>();

/** Each outlet a command names, as the group holds it: none of another group's (6.14). */
const outletRows = (outletIds: readonly OutletId[]) => Object.fromEntries(outletIds.map((outletId) => [outletId, row(outlets, outletId)]));

/** The account a command names, and the group's owners (R10). */
const accountAndOwners = (command: { readonly body: { readonly staffId: StaffId } }) => ({ account: row(staffList, command.body.staffId), owners: row(staffOwners, GROUP_ROW) });

type ScopeRefusal = 'no outlets' | 'owner holds every outlet' | 'operations manager holds every outlet' | 'unknown outlet' | 'no stock locations' | 'stock locations are for a warehouse manager' | 'outlets are for an outlet manager';

function scopeRefusal(role: AccountRole, outletIds: readonly OutletId[], stockLocationIds: readonly StockLocationId[], held: Readonly<Record<string, unknown>>): ScopeRefusal | null {
  if (role !== 'warehouse-manager' && stockLocationIds.length > 0) return 'stock locations are for a warehouse manager';
  switch (role) {
    case 'owner':
      return outletIds.length > 0 ? 'owner holds every outlet' : null;
    case 'operations-manager':
      return outletIds.length > 0 ? 'operations manager holds every outlet' : null;
    case 'outlet-manager':
      return outletsRefusal(outletIds, held);
    case 'warehouse-manager':
      if (outletIds.length > 0) return 'outlets are for an outlet manager';
      return stockLocationIds.length === 0 ? 'no stock locations' : null;
  }
}

const placesOf = (role: AccountRole, staffId: StaffId, stockLocationIds: readonly StockLocationId[]) => (role === 'warehouse-manager' ? [StaffStockLocationsSet.emit({ staffId, stockLocationIds: [...stockLocationIds] }, {})] : []);

/** What an outlet manager's outlets need: one or more, each the group's. */
function outletsRefusal(outletIds: readonly OutletId[], held: Readonly<Record<string, unknown>>): 'no outlets' | 'unknown outlet' | null {
  if (outletIds.length === 0) return 'no outlets';
  return outletIds.some((outletId) => held[outletId] === undefined) ? 'unknown outlet' : null;
}

/** Whether the account is the only owner the group holds (R10). */
const lastOwner = (account: StaffRow, owners: OwnersRow | undefined): boolean => account.role === 'owner' && (owners?.owners ?? []).every((staffId) => staffId === account.staffId);

const callerManages = (command: { readonly actor: Actor; readonly access?: StaffAccess }, ...roles: readonly ActorRole[]): boolean => {
  if (command.actor.kind !== 'staff') return true;
  const by = command.access?.role;
  return by !== undefined && roles.every((role) => managesRole(by, role));
};

/** The account, held when it exists and has not ended. */
function live(account: StaffRow | undefined): StaffRow | 'unknown account' | 'account ended' {
  if (account === undefined) return 'unknown account';
  return account.endedAt === null ? account : 'account ended';
}

/**
 * Pure: state in through `load`, a decision out (fnb-pos
 * docs/spec/staff-roles.md R9 to R13). The role gate (the owner and the
 * operations manager, D-086) runs in the runtime before any of these; here
 * an account is changed only by a caller who manages both the role it holds
 * and the role it would hold (`owner only`, R-037), then the account itself.
 */
export const decider = define({
  'add staff': on('add staff', {
    load: (command) => ({ ...outletRows(command.body.outletIds), account: row(staffList, command.body.staffId) }),
    decide(state, command) {
      const { staffId, role, outletIds, stockLocationIds } = command.body;
      if (!callerManages(command, role)) return refuse('owner only');
      if (state['account'] !== undefined) return refuse('account exists');
      const scope = scopeRefusal(role, outletIds, stockLocationIds, state);
      if (scope !== null) return refuse(scope);
      return accept([StaffAdded.emit({ staffId, role, outletIds }, {}), ...placesOf(role, staffId, stockLocationIds)]);
    },
  }),

  'set staff role': on('set staff role', {
    load: (command) => ({ ...outletRows(command.body.outletIds), ...accountAndOwners(command) }),
    decide(state, command) {
      const { staffId, role, outletIds, stockLocationIds } = command.body;
      const account = live(state.account);
      if (typeof account === 'string') return refuse(account);
      if (!callerManages(command, account.role, role)) return refuse('owner only');
      const scope = scopeRefusal(role, outletIds, stockLocationIds, state);
      if (scope !== null) return refuse(scope);
      if (role !== 'owner' && lastOwner(account, state.owners)) return refuse('last owner');
      return accept([StaffRoleSet.emit({ staffId, role, outletIds }, {}), ...placesOf(role, staffId, stockLocationIds)]);
    },
  }),

  'set staff outlets': on('set staff outlets', {
    load: (command) => ({ ...outletRows(command.body.outletIds), account: row(staffList, command.body.staffId) }),
    decide(state, command) {
      const { staffId, outletIds } = command.body;
      const account = live(state.account);
      if (typeof account === 'string') return refuse(account);
      if (!callerManages(command, account.role)) return refuse('owner only');
      if (account.role !== 'outlet-manager') return refuse('not an outlet manager');
      const scope = outletsRefusal(outletIds, state);
      if (scope !== null) return refuse(scope);
      return accept([StaffOutletsSet.emit({ staffId, outletIds }, {})]);
    },
  }),

  'set staff stock locations': on('set staff stock locations', {
    load: (command) => ({ account: row(staffList, command.body.staffId) }),
    decide(state, command) {
      const { staffId, stockLocationIds } = command.body;
      const account = live(state.account);
      if (typeof account === 'string') return refuse(account);
      if (!callerManages(command, account.role)) return refuse('owner only');
      if (account.role !== 'warehouse-manager') return refuse('not a warehouse manager');
      if (stockLocationIds.length === 0) return refuse('no stock locations');
      return accept([StaffStockLocationsSet.emit({ staffId, stockLocationIds }, {})]);
    },
  }),

  'reset staff password': on('reset staff password', {
    load: (command) => ({ account: row(staffList, command.body.staffId) }),
    decide(state, command) {
      const account = live(state.account);
      if (typeof account === 'string') return refuse(account);
      if (!callerManages(command, account.role)) return refuse('owner only');
      return accept([StaffPasswordReset.emit({ staffId: command.body.staffId }, {})]);
    },
  }),

  'end staff': on('end staff', {
    load: accountAndOwners,
    decide(state, command) {
      const account = live(state.account);
      if (typeof account === 'string') return refuse(account);
      if (!callerManages(command, account.role)) return refuse('owner only');
      if (lastOwner(account, state.owners)) return refuse('last owner');
      return accept([StaffEnded.emit({ staffId: command.body.staffId }, {})]);
    },
  }),

  'add first owner': on('add first owner', {
    load: accountAndOwners,
    decide(state, command) {
      if ((state.owners?.owners.length ?? 0) > 0) return refuse('group has an owner');
      if (state.account !== undefined) return refuse('account exists');
      return accept([StaffAdded.emit({ staffId: command.body.staffId, role: 'owner', outletIds: [] }, {})]);
    },
  }),

  'carry staff over': on('carry staff over', {
    load: (command) => ({ account: row(staffList, command.body.staffId) }),
    decide(state, command) {
      const { staffId, roleBefore } = command.body;
      if (state.account !== undefined) return refuse('account exists');
      if (roleBefore === 'manager') return accept([StaffAdded.emit({ staffId, role: 'owner', outletIds: [] }, {})]);
      return accept([StaffAdded.emit({ staffId, role: 'cashier', outletIds: [] }, {}), StaffEnded.emit({ staffId }, {})]);
    },
  }),
});
