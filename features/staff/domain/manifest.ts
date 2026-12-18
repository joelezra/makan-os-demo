import { declareFeature, defineFeature } from '@makan/contracts';
import { AddFirstOwner, AddStaff, CarryStaffOver, EndStaff, ResetStaffPassword, SetStaffOutlets, SetStaffRole, SetStaffStockLocations, commands } from './commands.ts';
import { decider } from './decider.ts';
import { StaffAdded, StaffEnded, StaffOutletsSet, StaffPasswordReset, StaffRoleSet, StaffStockLocationsSet, events } from './events.ts';
import { StaffRow, accessOf, projections, staffList } from './projections.ts';

/**
 * The declaration (fnb-pos docs/spec/staff-roles.md section 3, "Staff changes
 * become events"). The role gate's refusal (`not allowed`) is the runtime's,
 * before `decide` (@makan/contracts GATE_REFUSALS); what a command refuses
 * here is about the account: `owner only` (the caller does not manage the
 * role the account holds or would hold, `managesRole`, R-037), `last owner` (R10), `no outlets` (an outlet manager holds one or
 * more, R1), `owner holds every outlet` (an owner is given none),
 * `operations manager holds every outlet` (an operations manager is given
 * none, D-086), `unknown outlet` (not the group's, 6.14), `not an outlet
 * manager` (outlets set on an owner or an operations manager), `account
 * ended`, `account exists`, `group has an owner` (R13). A warehouse manager
 * (staff.warehouse-manager-scope): `no stock locations` (one holds one or
 * more), `stock locations are for a warehouse manager` (given to another
 * role), `outlets are for an outlet manager` (outlets given to a warehouse
 * manager), `not a warehouse manager` (stock locations set on another role).
 */
export const declared = declareFeature(commands, events)({
  name: 'staff',
  pillar: 'none',
  intent: "The group's staff accounts and their roles: an owner holds the whole group, an operations manager runs every outlet of it without the owner's keys, an outlet manager only the outlets they were given, a warehouse manager only the warehouses they were given. An owner adds, changes, resets or ends any account, an operations manager only an outlet manager's or a warehouse manager's, each change an event naming who made it.",
  commands: {
    'add staff': {
      command: AddStaff,
      emits: ['staff added', 'staff stock locations set'],
      refuses: ['owner only', 'account exists', 'no outlets', 'owner holds every outlet', 'operations manager holds every outlet', 'unknown outlet', 'no stock locations', 'stock locations are for a warehouse manager', 'outlets are for an outlet manager'],
    },
    'set staff role': {
      command: SetStaffRole,
      emits: ['staff role set', 'staff stock locations set'],
      refuses: ['owner only', 'unknown account', 'account ended', 'no outlets', 'owner holds every outlet', 'operations manager holds every outlet', 'unknown outlet', 'last owner', 'no stock locations', 'stock locations are for a warehouse manager', 'outlets are for an outlet manager'],
    },
    'set staff outlets': { command: SetStaffOutlets, emits: ['staff outlets set'], refuses: ['owner only', 'unknown account', 'account ended', 'not an outlet manager', 'no outlets', 'unknown outlet'] },
    'set staff stock locations': { command: SetStaffStockLocations, emits: ['staff stock locations set'], refuses: ['owner only', 'unknown account', 'account ended', 'not a warehouse manager', 'no stock locations'] },
    'reset staff password': { command: ResetStaffPassword, emits: ['staff password reset'], refuses: ['owner only', 'unknown account', 'account ended'] },
    'end staff': { command: EndStaff, emits: ['staff ended'], refuses: ['owner only', 'unknown account', 'account ended', 'last owner'] },
    'add first owner': { command: AddFirstOwner, emits: ['staff added'], refuses: ['group has an owner', 'account exists'] },
    'carry staff over': { command: CarryStaffOver, emits: ['staff added', 'staff ended'], refuses: ['account exists'] },
  },
  events: {
    'staff added': StaffAdded,
    'staff role set': StaffRoleSet,
    'staff outlets set': StaffOutletsSet,
    'staff password reset': StaffPasswordReset,
    'staff ended': StaffEnded,
    'staff stock locations set': StaffStockLocationsSet,
  },
});

export const manifest = defineFeature(declared, {
  decider,
  records: [],
  projections,
  processes: [],
  seams: [],
  consumes: [],
  staffAccounts: {
    projection: staffList,
    accessOf: (row) => {
      const held = StaffRow.safeParse(row);
      return held.success ? accessOf(held.data) : null;
    },
    accountOf: (row) => {
      const held = StaffRow.safeParse(row);
      return held.success ? { role: held.data.role, endedAt: held.data.endedAt } : null;
    },
    endsSessions: [StaffPasswordReset, StaffEnded],
    commands: { add: AddStaff, addFirstOwner: AddFirstOwner, resetPassword: ResetStaffPassword, carryOver: CarryStaffOver },
  },
});
