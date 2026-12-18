import { z } from 'zod';
import { AgentId, CrewMemberId, RecordId, StaffId, StationId, SupplierContactId, SupplierId } from './ids.ts';
import { ActorRole } from './staff-access.ts';

/**
 * The eight actor kinds of the spec. `customer` carries no id and no personal
 * data: it is the anonymous person at an unattended station or on the public
 * sign-up page. `member` is a person whose member pass the cloud recognised:
 * the member id, nothing personal (CRM ruling of 2026-10-14). `supplier` is a supplier contact the cloud signed in on the supplier portal: the contact id and the supplier the cloud read for it, nothing personal (fnb-pos docs/spec/procurement.md 7). `crew` is a crew member signed in
 * to the staff app (fnb-pos docs/spec/staff-app.md A1, A2): no command center gate admits it. `supervised` always names the approving staff id (ADR 0005 A.3).
 * Illegal combinations (a customer with an id, a supervised actor without an
 * approver) are unrepresentable.
 */
export const Actor = z.discriminatedUnion('kind', [
  /**
   * `role` is the account's role when it acted, as the runtime read it from the staff list (staff-access.ts);
   * a logged actor from before the migration names a legacy role, and one from before roles none, read as manager.
   * No gate reads it: the runtime reads the account's access afresh on every request (R11).
   */
  z.object({ kind: z.literal('staff'), staffId: StaffId, role: ActorRole.default('manager') }),
  z.object({ kind: z.literal('supervised'), agentId: AgentId, approvedBy: StaffId }),
  z.object({ kind: z.literal('system'), process: z.string().min(1) }),
  z.object({ kind: z.literal('device'), stationId: StationId }),
  z.object({ kind: z.literal('customer') }),
  z.object({ kind: z.literal('member'), memberId: RecordId }),
  z.object({ kind: z.literal('supplier'), supplierContactId: SupplierContactId, supplierId: SupplierId }),
  z.object({ kind: z.literal('crew'), crewMemberId: CrewMemberId }),
]);
export type Actor = z.infer<typeof Actor>;
export type ActorKind = Actor['kind'];
export const ACTOR_KINDS = ['staff', 'supervised', 'system', 'device', 'customer', 'member', 'supplier', 'crew'] as const satisfies readonly ActorKind[];
