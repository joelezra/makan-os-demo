import { z } from 'zod';
import { GROUP_ROW, Instant, OutletId, StaffAccess, StaffId, StockLocationId, defineProjection } from '@makan/contracts';
import { AddedRole, StaffAdded, StaffEnded, StaffOutletsSet, StaffPasswordReset, StaffRoleSet, StaffStockLocationsSet } from './events.ts';

export const StaffRow = z.object({ staffId: StaffId, role: AddedRole, outletIds: z.array(OutletId), stockLocationIds: z.array(StockLocationId), passwordResetAt: Instant.nullable(), endedAt: Instant.nullable() });
export type StaffRow = z.infer<typeof StaffRow>;

/**
 * One row per account: its role, its outlets or its warehouses, and whether
 * it has ended. A role change clears the warehouses, which the
 * `staff stock locations set` that follows it gives back. The
 * staff list the owner reads, the state the deciders hold an account to, and
 * what the cloud reads an account's access from on every request (R11,
 * `accessOf`). Sign-in's accounts table keeps the role and the end in step,
 * in the transaction that folds the event (section 3). An owner or an
 * operations manager reads it; no outlet manager does (R9).
 */
export const staffList = defineProjection({
  name: 'staff-list',
  staffReads: { 'operations-manager': 'all' },
  intent: "The group's staff accounts: each one's role, the outlets an outlet manager runs, the warehouses a warehouse manager holds, when its password was last reset and when an account ended.",
  consumes: [StaffAdded, StaffRoleSet, StaffOutletsSet, StaffPasswordReset, StaffEnded, StaffStockLocationsSet],
  row: StaffRow,
  query: z.object({ staffId: StaffId.optional() }),
  keyOf: (event) => event.payload.staffId,
  apply: (row, event): StaffRow => {
    if (event.kind === 'staff added') return { staffId: event.payload.staffId, role: event.payload.role, outletIds: event.payload.outletIds, stockLocationIds: [], passwordResetAt: null, endedAt: null };
    if (row === undefined) throw new Error(`staff-list: '${event.kind}' for ${event.payload.staffId}, which was never added`);
    switch (event.kind) {
      case 'staff role set':
        return { ...row, role: event.payload.role, outletIds: event.payload.outletIds, stockLocationIds: [] };
      case 'staff outlets set':
        return { ...row, outletIds: event.payload.outletIds };
      case 'staff stock locations set':
        return { ...row, stockLocationIds: event.payload.stockLocationIds };
      case 'staff password reset':
        return { ...row, passwordResetAt: event.eventTime };
      case 'staff ended':
        return { ...row, endedAt: event.eventTime };
    }
  },
});

/** The access a staff list row grants (R1, R11): none for an ended account or a cashier the migration recorded. */
export function accessOf(row: StaffRow): StaffAccess | null {
  if (row.endedAt !== null) return null;
  switch (row.role) {
    case 'owner':
      return { role: 'owner' };
    case 'operations-manager':
      return { role: 'operations-manager' };
    case 'outlet-manager': {
      const access = StaffAccess.safeParse({ role: 'outlet-manager', outletIds: row.outletIds });
      return access.success ? access.data : null;
    }
    case 'warehouse-manager': {
      const access = StaffAccess.safeParse({ role: 'warehouse-manager', stockLocationIds: row.stockLocationIds });
      return access.success ? access.data : null;
    }
    case 'cashier':
      return null;
  }
}

export const OwnersRow = z.object({ owners: z.array(StaffId) });
export type OwnersRow = z.infer<typeof OwnersRow>;

/**
 * The group's owners who have not ended, in one row: the state that holds
 * the last owner (R10) and opens a group once (R13). An owner or an operations manager reads it.
 */
export const staffOwners = defineProjection({
  name: 'staff-owners',
  staffReads: { 'operations-manager': 'all' },
  intent: "The group's owners still holding the role: the last of them cannot be made an outlet manager or ended, and a group with one is open.",
  consumes: [StaffAdded, StaffRoleSet, StaffEnded],
  row: OwnersRow,
  keyOf: () => GROUP_ROW,
  apply: (row, event): OwnersRow => {
    const others = (row?.owners ?? []).filter((staffId) => staffId !== event.payload.staffId);
    const isOwner = event.kind === 'staff ended' ? false : event.payload.role === 'owner';
    return { owners: isOwner ? [...others, event.payload.staffId] : others };
  },
});

export const projections = [staffList, staffOwners] as const;
