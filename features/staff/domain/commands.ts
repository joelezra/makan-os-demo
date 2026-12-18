import { z } from 'zod';
import { OPERATIONS_GATE, AccountRole, OutletId, StaffId, StockLocationId, defineCommand } from '@makan/contracts';
import { MOST_OUTLETS, MOST_STOCK_LOCATIONS } from './values.ts';

/**
 * An account's outlets as a command names them: what an owner picks for an
 * outlet manager. Empty for an owner, who holds every outlet (R1); one or more
 * for an outlet manager, else refused `no outlets`. The decider holds it to
 * that rule, so the terminal and the page can say why; the schema only bounds
 * what a request carries.
 */
const OutletIds = z.array(OutletId).max(MOST_OUTLETS);

const StockLocationIds = z.array(StockLocationId).max(MOST_STOCK_LOCATIONS);

/**
 * The staff commands of fnb-pos docs/spec/staff-roles.md section 3. Each is
 * an owner's or an operations manager's (OPERATIONS_GATE, D-086), on an
 * account whose roles the caller manages (`managesRole`, R-037), or a system
 * actor's (the migration, our ops opening a group). The email and the password stay with sign-in
 * (`staff_accounts`): the account route writes them and issues the command,
 * so neither rides a command or an event (R12).
 */
export const AddStaff = defineCommand({
  kind: 'add staff',
  intent: 'An owner adds a staff account to the group: an owner, an operations manager of every outlet, an outlet manager of the outlets named, or a warehouse manager of the warehouses named; an operations manager adds only an outlet manager or a warehouse manager (R1, R9, D-086, staff.warehouse-manager-scope).',
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ staffId: StaffId, role: AccountRole, outletIds: OutletIds.default([]), stockLocationIds: StockLocationIds.default([]) }),
});

export const SetStaffRole = defineCommand({
  kind: 'set staff role',
  intent: "An owner makes an account an owner, an operations manager of every outlet, an outlet manager of the outlets named, or a warehouse manager of the warehouses named; an operations manager only moves an account between outlet manager and warehouse manager; the group's last owner stays an owner (R9, R10, D-086). It holds from the account's next request (R11).",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ staffId: StaffId, role: AccountRole, outletIds: OutletIds.default([]), stockLocationIds: StockLocationIds.default([]) }),
});

export const SetStaffOutlets = defineCommand({
  kind: 'set staff outlets',
  intent: "An owner or an operations manager sets the outlets an outlet manager runs, one or more of the group's; an outlet taken away is refused on their next request, with no sign-out (R9, R11).",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ staffId: StaffId, outletIds: OutletIds }),
});

export const SetStaffStockLocations = defineCommand({
  kind: 'set staff stock locations',
  intent: "An owner or an operations manager sets the warehouses a warehouse manager holds, one or more; a warehouse taken away is refused on their next request, with no sign-out (staff.warehouse-manager-scope, R11).",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ staffId: StaffId, stockLocationIds: StockLocationIds.default([]) }),
});

export const ResetStaffPassword = defineCommand({
  kind: 'reset staff password',
  intent: "An owner resets a staff account's password, an operations manager an outlet manager's: every session of the account ends (R9, R11). The new password is written by the account route, never carried here.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ staffId: StaffId }),
});

export const EndStaff = defineCommand({
  kind: 'end staff',
  intent: "An owner ends a staff account, an operations manager an outlet manager's: it no longer signs in and its sessions end; the account stays, so the events it issued still name it. The group's last owner cannot be ended (R9, R10, R11).",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ staffId: StaffId }),
});

/**
 * Opening a group (R13): our ops add its first owner, once. Refused once the
 * group has an owner, so the ops credential never adds a second one: every
 * account after the first is an owner's or an operations manager's to add.
 */
export const AddFirstOwner = defineCommand({
  kind: 'add first owner',
  intent: 'Our ops open a group with its first owner, once: refused once the group has an owner, after which only an owner or an operations manager adds an account (R13, R9).',
  actorKinds: ['system'],
  ops: true,
  schema: z.object({ staffId: StaffId }),
});

/** The roles an account held before staff roles (section 4): a manager held the whole group, a cashier the counter. */
const RoleBefore = z.enum(['manager', 'cashier']);
type RoleBefore = z.infer<typeof RoleBefore>;

/**
 * The migration of section 4, by the system actor `migration`: an account
 * that held a role before staff roles is recorded in the staff list. A
 * manager becomes an owner; a cashier is recorded with its role and ended
 * at once, so the log holds every account's starting role (R12).
 */
export const CarryStaffOver = defineCommand({
  kind: 'carry staff over',
  intent: 'The migration records an account from before staff roles: a manager as an owner, a cashier as a cashier ended at once (staff-roles section 4).',
  actorKinds: ['system'],
  schema: z.object({ staffId: StaffId, roleBefore: RoleBefore }),
});

export const commands = [AddStaff, SetStaffRole, SetStaffOutlets, SetStaffStockLocations, ResetStaffPassword, EndStaff, AddFirstOwner, CarryStaffOver] as const;
