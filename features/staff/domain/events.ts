import { z } from 'zod';
import { AccountRole, GROUP_KIND, OutletId, StaffId, StockLocationId, defineEvent } from '@makan/contracts';

/**
 * The role a `staff added` event records: an account role, or `cashier` for
 * the migration's record of a cashier account it ends at once (section 4).
 * Never `manager` (R2, 6.20): a staff event naming it does not parse.
 */
export const AddedRole = z.enum([...AccountRole.options, 'cashier']);

/**
 * Every change to an account is an event (R12). The actor of the envelope is
 * the owner or the system actor who made it; the payload names the account,
 * its role and its outlets, never the email or the password. Group scope:
 * an account is the group's, and holds outlets rather than belonging to one.
 * The outlet list is empty for an owner, who holds every outlet (R1).
 */
export const StaffAdded = defineEvent({
  kind: 'staff added',
  version: 1,
  intent: 'A staff account joined the group with its role and, for an outlet manager, its outlets; the actor is the owner or the system actor that added it.',
  payload: z.object({ staffId: StaffId, role: AddedRole, outletIds: z.array(OutletId) }),
  traits: GROUP_KIND,
});

export const StaffRoleSet = defineEvent({
  kind: 'staff role set',
  version: 1,
  intent: "An account's role changed, with the outlets it now holds (none for an owner); the actor is the owner who changed it.",
  payload: z.object({ staffId: StaffId, role: AccountRole, outletIds: z.array(OutletId) }),
  traits: GROUP_KIND,
});

export const StaffOutletsSet = defineEvent({
  kind: 'staff outlets set',
  version: 1,
  intent: "An outlet manager's outlets changed: the whole set they now run; the actor is the owner who set them.",
  payload: z.object({ staffId: StaffId, outletIds: z.array(OutletId).min(1) }),
  traits: GROUP_KIND,
});

export const StaffPasswordReset = defineEvent({
  kind: 'staff password reset',
  version: 1,
  intent: "An account's password was reset and its sessions ended; the actor is the owner who reset it. The password is nowhere in it.",
  payload: z.object({ staffId: StaffId }),
  traits: GROUP_KIND,
});

export const StaffEnded = defineEvent({
  kind: 'staff ended',
  version: 1,
  intent: 'An account stopped signing in and its sessions ended; the account stays, so what it issued still names it. The actor is the owner or the migration.',
  payload: z.object({ staffId: StaffId }),
  traits: GROUP_KIND,
});

/**
 * A warehouse manager's stock locations (staff.warehouse-manager-scope): the
 * whole set they now hold. It follows `staff added` or `staff role set` in
 * the same command when the account is made a warehouse manager, so those two
 * events keep their shape, and stands alone when only the locations change.
 */
export const StaffStockLocationsSet = defineEvent({
  kind: 'staff stock locations set',
  version: 1,
  intent: "A warehouse manager's stock locations changed: the whole set they now hold; the actor is the owner or the operations manager who set them.",
  payload: z.object({ staffId: StaffId, stockLocationIds: z.array(StockLocationId).min(1) }),
  traits: GROUP_KIND,
});

export const events = [StaffAdded, StaffRoleSet, StaffOutletsSet, StaffPasswordReset, StaffEnded, StaffStockLocationsSet] as const;
