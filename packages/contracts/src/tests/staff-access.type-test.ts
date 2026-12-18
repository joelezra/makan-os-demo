import type { OutletId, RecordId } from '../ids.ts';
import type { OutletManagerRead, StaffGate } from '../staff-access.ts';

/** The staff roles shape (fnb-pos docs/spec/staff-roles.md section 3): what a command's or a list's gate may say. */
interface CloseBody {
  readonly outletId: OutletId;
  readonly reason: RecordId;
}

export const ownerOnly: StaffGate<CloseBody> = { roles: ['owner'], refusal: 'owner only' };
export const operations: StaffGate<CloseBody> = { roles: ['owner', 'operations-manager'], refusal: 'not allowed' };
export const byBody: StaffGate<CloseBody> = { roles: ['owner', 'operations-manager', 'outlet-manager'], outlet: { in: 'body', field: 'outletId' } };
export const byEnvelope: StaffGate<CloseBody> = { roles: ['owner', 'operations-manager', 'outlet-manager'], outlet: { in: 'envelope' } };
export const shared: StaffGate<CloseBody> = { roles: ['owner', 'operations-manager', 'outlet-manager'], outlet: { shared: true } };
/** A counter command names no outlet: it is the station's (spec Q3). */
export const atTheCounter: StaffGate<{ readonly pass: RecordId }> = { roles: ['owner', 'operations-manager', 'outlet-manager'], outlet: { fromStation: true } };

// @ts-expect-error 6.18: a command that admits outlet managers says where its outlet is.
export const noOutlet: StaffGate<CloseBody> = { roles: ['owner', 'operations-manager', 'outlet-manager'] };
// @ts-expect-error the outlet field holds an outlet id, not any field.
export const notAnOutlet: StaffGate<CloseBody> = { roles: ['owner', 'operations-manager', 'outlet-manager'], outlet: { in: 'body', field: 'reason' } };
// @ts-expect-error D-086: a gate that admits an outlet manager admits the operations manager above them.
export const skipsOperations: StaffGate<CloseBody> = { roles: ['owner', 'outlet-manager'], outlet: { in: 'body', field: 'outletId' } };
// @ts-expect-error D-086: the operations manager's gate names no outlet; they hold every one.
export const operationsWithOutlet: StaffGate<CloseBody> = { roles: ['owner', 'operations-manager'], outlet: { in: 'body', field: 'outletId' } };
// @ts-expect-error R2, 6.21: no gate names `manager`.
export const manager: StaffGate<CloseBody> = { roles: ['manager'], refusal: 'not allowed' };

interface StationRow {
  readonly stationId: RecordId;
  readonly outletId: OutletId;
}
export const outletRows: OutletManagerRead<StationRow> = { outletField: 'outletId' };
// @ts-expect-error R7: a list filters by a field that holds an outlet id.
export const notOutletRows: OutletManagerRead<StationRow> = { outletField: 'stationId' };
